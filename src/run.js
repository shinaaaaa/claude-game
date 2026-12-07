// ラン（一夜）の進行：マップ・マスの中身・永続ビルド（所持枠）・報酬・お店・休憩・「？」イベント・呪い・中断セーブ。
// 描画は src/runui.js、ゲームの状態遷移は src/game.js。ここは描画に依存しない（tests/balance.mjs が直接さわる）。
//
// 一夜 = FLOORS 階のマップ（LANES 本の道が枝分かれ・合流）＋ 最後にボス。1 戦 ≒ 1 分。
// 強化は二層：
//   - 戦闘中のレベルアップ = その戦闘だけの一時強化（game.upgradeLevels に重ねる）
//   - 永続ビルド = 戦闘後の報酬・お店・休憩・イベントで育つ。わざ 6 枠＋おまもり 6 枠
// 進化：わざを最大 ＋ 相方のおまもりを所持 → 報酬・休憩で「しんか」を選べる（わざの枠がそのまま進化する）。
import { UPGRADES, getUpgrade, EVO_OF, kindOf, weightedPick, RARITY } from './upgrades.js';
import { ELITE_IDS } from './enemies.js';

export const FLOORS = 10;          // ふつうの階（0..FLOORS-1）。その上がボス
export const LANES = 4;
export const SLOT_MAX = 6;         // わざ・おまもり それぞれの枠
export const BATTLE_TIME = 60;     // ふつうの戦闘：この世界秒を生きのびればクリア
export const BASE_LIGHT = 100;

export const NODE_TYPES = {
  battle: { label: '戦闘', short: '戦', color: '#cbb8f0' },
  elite: { label: '強敵', short: '強', color: '#ff8fae' },
  shop: { label: 'お店', short: '店', color: '#ffd98a' },
  rest: { label: '休憩', short: '休', color: '#bfe3ff' },
  event: { label: '？', short: '？', color: '#e2d4ff' },
  boss: { label: 'ボス', short: '月', color: '#ff6b8a' },
};

/** 呪い（お店の代価・イベントの代わり）：次の n 戦だけ */
export const CURSES = {
  haste: { name: '早足の悪夢', desc: '悪夢の足が すこし速い' },
  tough: { name: 'かたい悪夢', desc: '悪夢が すこし硬い' },
  fragile: { name: 'もろい夢', desc: '受けるダメージ +25%' },
  drowsy: { name: 'ねぼけまなこ', desc: '突進のたまりが 30% おそい' },
};

// ---- 難易度（階の深さ）----------------------------------------------------------
/** 階 f のふつうの戦闘の「実効時間」の下駄（enemies.js の時間曲線に足す） */
export const floorBase = (f) => f * 26;
export const ELITE_HP_MUL = (f) => 1 + f * 0.16;
export const BOSS_HP = 22000;

// ---- 乱数（マップは種から作り直せるように） -------------------------------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const shuffle = (arr, rnd) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

// ---- マップ ---------------------------------------------------------------------
/**
 * スレイ・ザ・スパイア風：いくつかの道を下から上へ引き、交差しないように枝分かれ・合流させる。
 * nodes: [{id, f, c, type, next:[id], ev?, elite?}]。最後の階のマスはすべてボスへつながる。
 */
export function generateMap(seed) {
  const rnd = mulberry32(seed);
  const key = (f, c) => f * 10 + c;
  const nodes = new Map();
  const edges = new Set();   // "f,c1,c2"
  const ensure = (f, c) => { const k = key(f, c); if (!nodes.has(k)) nodes.set(k, { id: k, f, c, type: null, next: [] }); return nodes.get(k); };
  const crosses = (f, a, b) => {
    for (const e of edges) {
      const [ef, ea, eb] = e.split(',').map(Number);
      if (ef !== f) continue;
      if ((a < ea && b > eb) || (a > ea && b < eb)) return true;
    }
    return false;
  };
  const PATHS = 4;
  const starts = shuffle([0, 1, 2, 3], rnd);
  for (let p = 0; p < PATHS; p++) {
    let c = p < 2 ? starts[p] : Math.floor(rnd() * LANES);
    ensure(0, c);
    for (let f = 0; f < FLOORS - 1; f++) {
      const opts = shuffle([c - 1, c, c + 1].filter((x) => x >= 0 && x < LANES), rnd);
      let nc = opts.find((x) => !crosses(f, c, x));
      if (nc === undefined) nc = c;
      edges.add(`${f},${c},${nc}`);
      const a = ensure(f, c), b = ensure(f + 1, nc);
      if (!a.next.includes(b.id)) a.next.push(b.id);
      c = nc;
    }
  }
  const boss = { id: key(FLOORS, 0), f: FLOORS, c: (LANES - 1) / 2, type: 'boss', next: [] };
  for (const n of nodes.values()) if (n.f === FLOORS - 1) n.next.push(boss.id);
  nodes.set(boss.id, boss);
  // マスの種類
  const parents = new Map();
  for (const n of nodes.values()) for (const id of n.next) (parents.get(id) || parents.set(id, []).get(id)).push(n);
  const list = [...nodes.values()].sort((a, b) => a.f - b.f || a.c - b.c);
  const evPool = shuffle(EVENTS.map((e) => e.id), rnd);
  let evI = 0;
  for (const n of list) {
    if (n.type) continue;
    if (n.f === 0) { n.type = 'battle'; continue; }
    if (n.f === FLOORS - 1) { n.type = 'rest'; continue; }
    const par = parents.get(n.id) || [];
    const sibTypes = new Set();
    for (const pa of par) for (const sid of pa.next) { const sb = nodes.get(sid); if (sb && sb !== n && sb.type) sibTypes.add(sb.type); }
    const parTypes = new Set(par.map((x) => x.type));
    const W = [
      ['battle', 46],
      ['event', 22],
      ['elite', n.f >= 3 ? 14 : 0],
      ['rest', n.f >= 3 && n.f !== FLOORS - 2 ? 10 : 0],
      ['shop', n.f >= 2 ? 9 : 0],
    ];
    let type = 'battle';
    for (let tries = 0; tries < 12; tries++) {
      const w = W.map(([, x]) => x);
      type = W[weightedPick(W, w, rnd)][0];
      // 強敵・休憩・お店は続けない。兄弟（同じマスから行ける先）はなるべく違う種類に
      if (type !== 'battle' && type !== 'event' && parTypes.has(type)) continue;
      if (sibTypes.has(type) && tries < 8) continue;
      break;
    }
    n.type = type;
  }
  for (const n of list) {
    if (n.type === 'event') n.ev = evPool[evI++ % evPool.length];
    if (n.type === 'elite') n.elite = ELITE_IDS[Math.floor(rnd() * ELITE_IDS.length)];
    n.next.sort((a, b) => nodes.get(a).c - nodes.get(b).c);
  }
  return list;
}

// ---- ラン ------------------------------------------------------------------------
export function newRun(seed = (Math.random() * 2 ** 31) | 0) {
  const map = generateMap(seed);
  return {
    v: 1,
    seed,
    map,
    at: null,             // 最後に終えたマスの id（null = まだ出発前）
    path: [],             // 通ったマス
    cur: null,            // いま中にいるマス（中断から戻ったら入り直す）
    slots: { weapon: [], passive: [] },   // [{id, lv, evo?}]
    light: BASE_LIGHT,    // 星明かり（戦闘をまたいで持ち越す）
    maxBonus: 0,          // 星明かりの最大の加減（お店の代価・イベント）
    curses: [],           // [{id, n}]
    pending: null,        // 報酬の途中など {kind:'reward', offers, rounds, elite}
    stats: { kills: 0, time: 0, maxCombo: 0, battles: 0, elites: 0, maxLevel: 0, bossTime: 0 },
    evoReady: [],         // しんかできるわざ（気づかせる表示用）
    lastEvent: null,
  };
}

export const nodeById = (run, id) => run.map.find((n) => n.id === id);
/** 次に進めるマス */
export function choices(run) {
  if (run.at === null) return run.map.filter((n) => n.f === 0);
  const cur = nodeById(run, run.at);
  return (cur?.next || []).map((id) => nodeById(run, id));
}
export const floorOf = (run) => (run.at === null ? -1 : nodeById(run, run.at)?.f ?? -1);

// ---- 永続ビルド ---------------------------------------------------------------------
export function permLevels(run) {
  const o = {};
  for (const k of ['weapon', 'passive']) for (const s of run.slots[k]) { o[s.id] = s.lv; if (s.evo) o[s.evo] = 1; }
  return o;
}
export const ownedLevel = (run, id) => permLevels(run)[id] || 0;
export const slotOf = (run, id) => run.slots.weapon.find((s) => s.id === id) || run.slots.passive.find((s) => s.id === id) || null;

/** しんかの準備ができたわざ（最大・相方所持・まだ進化していない） */
export function readyEvolutions(run) {
  const out = [];
  for (const s of run.slots.weapon) {
    const evo = EVO_OF[s.id];
    if (!evo || s.evo) continue;
    if (s.lv >= getUpgrade(s.id).maxLevel && slotOf(run, evo.partner)) out.push(evo);
  }
  return out;
}

/** 強化 u を永続ビルドに 1 段階入れられるか：'up'（レベルアップ）| 'new'（空き枠へ）| 'full'（入れかえが必要）| 'max' | 'evo' */
export function canTake(run, u) {
  if (u.rarity === 'evolution') return readyEvolutions(run).includes(u) ? 'evo' : 'max';
  const s = slotOf(run, u.id);
  if (s) return s.lv >= u.maxLevel ? 'max' : 'up';
  return run.slots[kindOf(u)].length < SLOT_MAX ? 'new' : 'full';
}

/**
 * 強化を永続ビルドへ。replaceIndex = 枠がいっぱいのとき手放す枠の番号。
 * 戻り値 {ok, evolved?, newlyReady:[evo]}（newlyReady = この取得で しんか できるようになったもの）
 */
export function takeUpgrade(run, u, replaceIndex = -1) {
  const before = readyEvolutions(run).map((e) => e.id);
  const kind = kindOf(u);
  const r = canTake(run, u);
  let evolved = null;
  if (r === 'evo') {
    const s = run.slots.weapon.find((x) => x.id === u.base);
    s.evo = u.id; evolved = u;
  } else if (r === 'up') slotOf(run, u.id).lv++;
  else if (r === 'new') run.slots[kind].push({ id: u.id, lv: 1 });
  else if (r === 'full') {
    if (replaceIndex < 0 || replaceIndex >= run.slots[kind].length) return { ok: false };
    run.slots[kind].splice(replaceIndex, 1, { id: u.id, lv: 1 });
  } else return { ok: false };
  // とったときの回復（星明かりのヴェール）は持ち越しの星明かりにも
  if (u.id === 'veil') run.light += 20;
  if (u.id === 'evo_dreamland') run.light += 40;
  clampLight(run);
  const newlyReady = readyEvolutions(run).filter((e) => !before.includes(e.id));
  run.evoReady = readyEvolutions(run).map((e) => e.id);
  return { ok: true, evolved, newlyReady };
}

/** 枠を手放す（お店の代価・入れかえ） */
export function dropSlot(run, kind, index) {
  run.slots[kind].splice(index, 1);
  run.evoReady = readyEvolutions(run).map((e) => e.id);
  clampLight(run);
}

/**
 * ビルドをネムにかける（戦闘のはじめ・最大星明かりの計算）。game.upgradeLevels に永続の段階を入れる。
 * 進化はわざの最大段階のあとにかける。
 */
export function applyBuild(run, game, applyFn) {
  const order = [...run.slots.passive, ...run.slots.weapon];
  for (const s of order) {
    const u = getUpgrade(s.id);
    if (!u) continue;
    for (let i = 0; i < s.lv; i++) applyFn(game, u, true);
  }
  for (const s of run.slots.weapon) if (s.evo) applyFn(game, getUpgrade(s.evo), true);
  game.player.maxLight += run.maxBonus;
}

/** ビルド込みの最大星明かり（戦闘外の表示用） */
export function maxLightOf(run) {
  let m = BASE_LIGHT + run.maxBonus;
  for (const s of run.slots.passive) if (s.id === 'veil') m += 20 * s.lv;
  for (const s of run.slots.weapon) if (s.evo === 'evo_dreamland') m += 40;
  return Math.max(40, m);
}
export function clampLight(run) { run.light = Math.max(1, Math.min(maxLightOf(run), run.light)); }
export function healPct(run, pct) { const before = run.light; run.light += maxLightOf(run) * pct; clampLight(run); return Math.round(run.light - before); }

// ---- しんかへの道 ------------------------------------------------------------------
/**
 * 持っているわざごとの「しんかへの道」：left = のこり手数（わざの残り段階 ＋ 相方がなければ 1）、
 * next = 次の一歩になる強化（わざ +1、最大なら相方のおまもり。そろっていれば null）。
 */
export function evoPaths(run) {
  const out = [];
  for (const s of run.slots.weapon) {
    const evo = EVO_OF[s.id];
    if (!evo || s.evo) continue;
    const max = getUpgrade(s.id).maxLevel, hasP = !!slotOf(run, evo.partner);
    out.push({ slot: s, evo, left: Math.max(0, max - s.lv) + (hasP ? 0 : 1),
      next: s.lv < max ? getUpgrade(s.id) : hasP ? null : getUpgrade(evo.partner) });
  }
  return out;
}
/**
 * 報酬・お店に必ず 1 枚入れる「道の一歩」：いちばん進化に近い道の次の一歩（同点ならランダム）。
 * わざをまだ持っていなければ、わざ（＝どれも進化の元）を 1 枚。どちらもなければ null。
 */
export function evoPathStep(run, exclude = []) {
  // ためぎゅっ（止まって溜める）は作り直し予定：その道は保証しない（ふつうの重みでは出る）
  const ps = evoPaths(run).filter((p) => p.next && !exclude.includes(p.next.id) && p.slot.id !== 'charge');
  if (ps.length) {
    const min = Math.min(...ps.map((p) => p.left));
    const c = ps.filter((p) => p.left === min);
    return c[Math.floor(Math.random() * c.length)].next;
  }
  return null;
}

// ---- 報酬・お店の候補 -------------------------------------------------------------
/**
 * 永続ビルドの候補 n 個。しんかの準備ができていれば必ず 1 枚目に入れる。
 * しんかへの道（evoPathStep）の一歩も必ず 1 枚入る＝狙えば一夜で進化に届く。
 * わざを持っていなければ、わざが必ず 1 枚入る。
 * opt.rare: きらきら寄り（強敵・お店）。opt.exclude: 除く id。opt.noPath: 道の一歩を保証しない。
 */
export function rollPerm(run, n = 3, opt = {}) {
  const out = rollPermFree(run, n, opt);
  if (opt.noPath) return out;
  const fixed = out.filter((u) => u.rarity === 'evolution').length;
  if (fixed >= n) return out;
  const exclude = opt.exclude || [];
  const step = evoPathStep(run, exclude);
  const isStep = step ? (u) => u === step : run.slots.weapon.length === 0 ? (u) => kindOf(u) === 'weapon' : null;
  if (!isStep || out.some(isStep)) return out;
  let card = step;
  if (!card) {
    const lv = permLevels(run);
    const ws = UPGRADES.filter((u) => u.rarity !== 'evolution' && kindOf(u) === 'weapon' && !lv[u.id] && !exclude.includes(u.id)
      && u.id !== 'charge');   // ためぎゅっ（止まって溜める）は作り直し予定：保証の札にはしない
    if (!ws.length) return out;
    card = ws[weightedPick(ws, ws.map((u) => RARITY[u.rarity]?.weight ?? 5))];
  }
  // 進化の札は先頭のまま、残りのどこか 1 枚を入れかえる（足りなければ足す）
  if (out.length < n) out.push(card);
  else out[fixed + Math.floor(Math.random() * (n - fixed))] = card;
  return out;
}

function rollPermFree(run, n, opt) {
  const out = [];
  if (!opt.noEvo) for (const evo of readyEvolutions(run)) if (out.length < n) out.push(evo);
  const lv = permLevels(run);
  const pool = UPGRADES.filter((u) => u.rarity !== 'evolution' && !out.includes(u) && !(opt.exclude || []).includes(u.id)
    && (lv[u.id] || 0) < u.maxLevel && (!opt.kind || kindOf(u) === opt.kind));
  const weights = pool.map((u) => {
    let w = RARITY[u.rarity]?.weight ?? 5;
    if (opt.rare && u.rarity === 'rare') w *= 2;
    const owned = lv[u.id] || 0;
    if (owned) w *= kindOf(u) === 'weapon' ? 3 : 2.2;   // ビルドを尖らせやすく（わざは特に＝進化に届きやすく）
    else if (run.slots[kindOf(u)].length >= SLOT_MAX) w *= 0.35;   // 枠がいっぱいの種類の新顔は控えめ
    // 進化の相方：持っているわざの相方は出やすく
    for (const s of run.slots.weapon) {
      if (s.evo || EVO_OF[s.id]?.partner !== u.id) continue;
      const base = UPGRADES.find((x) => x.id === s.id);
      w *= s.lv >= (base?.maxLevel ?? 4) ? 7 : 2.5;   // 元が最大なら「あと1つ」で進化：ぐっと出やすく
      break;
    }
    // 相方のおまもりを持っているなら、その元のわざも出やすく
    if (kindOf(u) === 'weapon' && run.slots.passive.some((s) => EVO_OF[u.id]?.partner === s.id)) w *= 2;
    // わざ（進化の元）は序盤ほど出やすく
    if (kindOf(u) === 'weapon' && run.slots.weapon.length < 2) w *= 1.6;
    return w;
  });
  while (out.length < n && pool.length) {
    const i = weightedPick(pool, weights);
    out.push(pool[i]);
    pool.splice(i, 1); weights.splice(i, 1);
  }
  return out;
}

/** お店：お金のかわりに「とりかえっこ」。代価 cost: 'give'（もっているものを1つ手放す）| 'light'（星明かりの最大 -15）| 'curse'（呪い 2 戦） */
export function rollShop(run) {
  const items = rollPerm(run, 3, { rare: true, noEvo: true });
  const costs = shuffle(['give', 'light', 'curse'], Math.random);
  const curseIds = shuffle(Object.keys(CURSES), Math.random);
  return items.map((u, i) => {
    let cost = costs[i];
    if (cost === 'give' && run.slots.weapon.length + run.slots.passive.length === 0) cost = 'light';
    return { id: u.id, cost, curse: cost === 'curse' ? curseIds[i] : null, sold: false };
  });
}
export const SHOP_LIGHT_COST = 15;

export function addCurse(run, id, n = 2) {
  const c = run.curses.find((x) => x.id === id);
  if (c) c.n += n; else run.curses.push({ id, n });
}

// ---- 戦闘の設定 ---------------------------------------------------------------------
/** マスの種類と階から、戦闘の設定（enemies.js の WaveDirector が読む） */
export function battleConfig(run, node) {
  const f = node.f;
  const has = (id) => run.curses.some((c) => c.id === id);
  const cfg = {
    kind: node.type, floor: f,
    base: floorBase(f), tScale: 1, spawnMul: 1,
    hpMul: has('tough') ? 1.25 : 1, spdMul: has('haste') ? 1.15 : 1,
    duration: node.type === 'battle' ? BATTLE_TIME : 0,
    dmgMul: f <= 2 ? 0.85 : 1,   // はじめの数戦はやさしめ
  };
  if (node.type === 'elite') {
    cfg.elite = node.elite;
    cfg.eliteHpMul = ELITE_HP_MUL(f) * (has('tough') ? 1.15 : 1);
    cfg.spawnMul = 0.5;
    cfg.dmgMul = 0.68 + f * 0.025;   // 浅い階のぬしは手加減（初見で読めるように）
    cfg.eliteDmgMul = 0.7 + f * 0.03;
  }
  if (node.type === 'boss') { cfg.base = floorBase(FLOORS); cfg.bossHp = BOSS_HP; cfg.spawnMul = 0.6; cfg.dmgMul = 0.75; }
  return cfg;
}
/** 呪いのネムへの効き目（戦闘のはじめに） */
export function applyCursesToPlayer(run, p) {
  for (const c of run.curses) {
    if (c.id === 'fragile') p.stats.dmgTakenMul = (p.stats.dmgTakenMul ?? 1) * 1.25;
    if (c.id === 'drowsy') p.stats.dashChargeTime *= 1.3;
  }
}
/** 戦闘が終わったら呪いを 1 戦ぶん減らす */
export function tickCurses(run) {
  for (const c of run.curses) c.n--;
  run.curses = run.curses.filter((c) => c.n > 0);
}

// ---- 「？」イベント ----------------------------------------------------------------
// どれも小さな夢の一場面。物語・設定の種明かしはしない。選択肢はすべて損得の取引。
// effect(run, api) → 結果の文（api：ゲーム側の補助。強化の獲得・戦闘の開始など）
const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];
/** ランダムな強化を 1 段階（入る所があるものだけ）。kind / rarity で絞る */
function gainRandom(run, f = () => true) {
  const lv = permLevels(run);
  const cand = UPGRADES.filter((u) => u.rarity !== 'evolution' && f(u) && (lv[u.id] || 0) < u.maxLevel
    && (lv[u.id] || run.slots[kindOf(u)].length < SLOT_MAX));
  if (!cand.length) return null;
  // もっているものを少し優先。しんかへの道の一歩（evoPathStep）はぐっと出やすく
  const step = evoPathStep(run);
  const w = cand.map((u) => (u === step ? 8 : lv[u.id] ? 2 : 1));
  const u = cand[weightedPick(cand, w)];
  takeUpgrade(run, u);
  return u;
}
function upgradeRandomOwned(run) {
  const owned = [...run.slots.weapon, ...run.slots.passive].filter((s) => s.lv < getUpgrade(s.id).maxLevel);
  if (!owned.length) return null;
  const step = evoPathStep(run);
  const s = owned[weightedPick(owned, owned.map((x) => (x.id === step?.id ? 4 : 1)))];
  const u = getUpgrade(s.id);
  takeUpgrade(run, u);
  return u;
}
const lvText = (run, u) => { const s = slotOf(run, u.id); return `『${u.name}』${s ? ` Lv${s.lv}` : ''}`; };

export const EVENTS = [
  {
    id: 'lake', title: 'ほしのみずうみ', icon: 'star',
    text: '星がしずかに映る みずうみ。\n水面の下で、なにかがきらりと光った。',
    choices: [
      { label: '手をのばす', desc: 'ランダムな おまもり +1　／　星明かり -12', fx(run) {
        const u = gainRandom(run, (x) => kindOf(x) === 'passive');
        run.light -= 12; clampLight(run);
        return u ? `つめたい水の中から ${lvText(run, u)} をすくいあげた。` : '水はつめたいだけだった…';
      } },
      { label: 'ほとりでひとやすみ', desc: '星明かり 20% 回復', fx(run) { const h = healPct(run, 0.2); return `水音を聞きながら、すこしうとうと。星明かり +${h}`; } },
    ],
  },
  {
    id: 'sheep', title: 'ねむれないひつじ', icon: 'sheep',
    text: '悪夢じゃない、ふつうのひつじが一匹。\nぱっちり目をあけて、こっちを見ている。',
    choices: [
      { label: 'こもりうたを うたう', desc: '星明かりの最大 +10　／　つぎの1戦「ねぼけまなこ」', fx(run) {
        run.maxBonus += 10; run.light += 10; clampLight(run); addCurse(run, 'drowsy', 1);
        return 'ひつじはすやすや。ネムまで ちょっと眠くなってきた… 星明かりの最大 +10';
      } },
      { label: 'いっしょに数をかぞえる', desc: 'ランダムな わざ +1　／　星明かり -15', fx(run) {
        const u = gainRandom(run, (x) => kindOf(x) === 'weapon');
        run.light -= 15; clampLight(run);
        return u ? `ひつじが百ぴき。数えおわったら ${lvText(run, u)} を思いついた。` : 'ひつじが百ぴき。…なにも起きなかった。';
      } },
    ],
  },
  {
    id: 'wish', title: 'ながれぼし', icon: 'comet',
    text: '夜空を、大きな流れ星がよこぎっていく。\nいまなら、ひとつだけ おねがいできそう。',
    choices: [
      { label: 'おねがいする', desc: '3つから1つ えらんで手に入る　／　つぎの2戦「早足の悪夢」', fx(run, api) {
        addCurse(run, 'haste', 2);
        api.pickReward({ rare: true });
        return null;
      } },
      { label: 'みおくる', desc: '星明かり 15% 回復', fx(run) { const h = healPct(run, 0.15); return `しっぽが消えるまで見ていた。星明かり +${h}`; } },
    ],
  },
  {
    id: 'pillows', title: 'まくらの山', icon: 'pillow',
    text: 'ふかふかの枕が、山のように積まれている。\nてっぺんの一つだけ、ほんのり光っている。',
    choices: [
      { label: 'とびこむ', desc: '星明かり 全回復　／　つぎの2戦「ねぼけまなこ」', fx(run) {
        run.light = maxLightOf(run); addCurse(run, 'drowsy', 2);
        return 'ぼふっ。ぜんぶ忘れてねむっちゃいそう… 星明かりが満ちた。';
      } },
      { label: 'てっぺんの枕をもらう', desc: 'もっている強化を1つ +1（ランダム）　／　星明かり -15', fx(run) {
        const u = upgradeRandomOwned(run) || gainRandom(run);
        run.light -= 15; clampLight(run);
        return u ? `登るのはたいへんだった。${lvText(run, u)} になった。` : 'てっぺんの枕は、ただの枕だった。';
      } },
    ],
  },
  {
    id: 'mirror', title: 'かがみの扉', icon: 'eye',
    text: 'ネムをうつす、大きな鏡。\n鏡の中のネムが、くすっと笑って手まねきしている。',
    choices: [
      { label: 'ふれてみる', desc: 'もっている強化を1つ えらんで +1　／　星明かりの最大 -10', fx(run, api) {
        run.maxBonus -= 10; clampLight(run);
        api.pickOwned('もっている強化を 1つ えらんでね（+1）');
        return null;
      } },
      { label: 'とおりすぎる', desc: 'なにもしない', fx() { return '鏡のネムは、ちょっとつまらなそうだった。'; } },
    ],
  },
  {
    id: 'fork', title: 'ゆめの分かれ道', icon: 'trail',
    text: '道が二つにわかれている。\n左からは うなり声、右からは 子守唄が聞こえる。',
    choices: [
      { label: '左へ', desc: '強敵とたたかう（勝てば ごほうびを2回）', fx(run, api) { api.fight('elite'); return null; } },
      { label: '右へ', desc: '星明かり 25% 回復', fx(run) { const h = healPct(run, 0.25); return `子守唄のほうへ。すこし足どりがかるい。星明かり +${h}`; } },
    ],
  },
  {
    id: 'candy', title: 'こぼれた金平糖', icon: 'candy',
    text: 'だれかがこぼした金平糖が、点々と光っている。\n甘いにおいがする。',
    choices: [
      { label: 'ひろって食べる', desc: 'ランダムな きらきら強化 +1　／　つぎの2戦「もろい夢」', fx(run) {
        const u = gainRandom(run, (x) => x.rarity === 'rare');
        addCurse(run, 'fragile', 2);
        return u ? `あまい…！ ${lvText(run, u)}。でも、ちょっと胸やけ。` : 'あまいけど、それだけだった。';
      } },
      { label: 'モフにあげる', desc: '星明かりの最大 +5、星明かり 10% 回復', fx(run) {
        run.maxBonus += 5; const h = healPct(run, 0.1);
        return `モフがうれしそうに耳をぱたぱた。星明かりの最大 +5、星明かり +${h}`;
      } },
    ],
  },
  {
    id: 'carousel', title: '夜のメリーゴーランド', icon: 'moon',
    text: 'だれも乗っていない木馬が、音もなく回っている。\n一周すると、なにかが入れかわるらしい。',
    choices: [
      { label: 'のってみる', desc: 'もっている強化を1つ手放し、べつの強化を2段階', fx(run) {
        const all = [...run.slots.weapon.map((s, i) => ['weapon', i, s]), ...run.slots.passive.map((s, i) => ['passive', i, s])];
        if (!all.length) { const u = gainRandom(run); return u ? `くるくる…手の中に ${lvText(run, u)}。` : 'くるくる…なにも起きなかった。'; }
        const [k, i, s] = pickRandom(all);
        const lost = getUpgrade(s.evo || s.id);
        dropSlot(run, k, i);
        const u = gainRandom(run, (x) => x.id !== s.id);
        if (u) takeUpgrade(run, u);
        return u ? `くるくる…『${lost.name}』が ${lvText(run, u)} に入れかわった。` : `くるくる…『${lost.name}』がどこかへ行ってしまった。`;
      } },
      { label: 'ながめる', desc: '星明かり 15% 回復', fx(run) { const h = healPct(run, 0.15); return `ぼんやり見ているうちに、気持ちがほどけた。星明かり +${h}`; } },
    ],
  },
];
export const eventById = (id) => EVENTS.find((e) => e.id === id) || EVENTS[0];

/** セーブ用：関数を持たない形に（run はもともと素のデータ） */
export function serialize(run) { return JSON.stringify(run); }
export function deserialize(text) {
  try {
    const r = JSON.parse(text);
    if (!r || r.v !== 1 || !Array.isArray(r.map)) return null;
    return r;
  } catch { return null; }
}
