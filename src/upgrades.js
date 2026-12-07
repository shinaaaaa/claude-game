// 強化（星のかけらで育つ、ネムのゆめの力）
// UPGRADES: {id, name, desc(level), maxLevel, color, rarity, kind, icon, apply(player, game, level)}
//   kind: 'weapon'（わざ）| 'passive'（おまもり）。一夜のビルドは各 6 枠（src/run.js）。
//   進化（rarity 'evolution'）は {base, partner} を持ち、requires = {base: 最大, partner: 1} を自動で作る
//   （「わざ A を最大 ＋ おまもり B を所持」）。進化は戦闘中のレベルアップには出ず、永続ビルドの報酬・休憩でのみ。
//   desc(level) の level は「現在のレベル」（未取得なら 0）。現在 → 次レベルの効果を返す。
//   apply(player, game, level) の level は「適用後のレベル」。
// rarity: 'common'（ふつう）| 'rare'（きらきら・連鎖の核）| 'evolution'（しんか）| 'fallback'

// 戦闘側が stats を未定義にしていても動くよう、基準値をここで持つ
const DEF = {
  moveSpeed: 230, dashDamage: 30, dashRange: 260, dashChargeTime: 1.2, maxDashCharges: 3, dashWidth: 44,
  lightRadiusMul: 1, regen: 0, magnet: 90, critChance: 0.05, critMult: 2,
  shardsOnHit: 0, shardsOnKill: 0, shardDamage: 12, shardPierce: 0, shardHoming: 0,
  explodeOnKill: 0, healOnKill: 0, healOnExplode: 0, orbitals: 0, afterimage: 0, chainLightning: 0, comboDamage: 0,
  landRadius: 84, landDamage: 0.5, landKnockback: 420,
  lance: 0, lanceCount: 1, charge: 0, chargeRate: 0, chargeCrit: 0, bigDamage: 0,
};

const st = (p) => (p.stats ??= {});
const get = (p, k) => st(p)[k] ?? DEF[k] ?? 0;
/** 加算 */
const add = (p, k, n) => { st(p)[k] = get(p, k) + n; };
/** 初回取得時の値を基準にした割合加算（表示と実効値を一致させる） */
const addPct = (p, k, pct) => {
  p._upBase ??= {};
  const base = (p._upBase[k] ??= get(p, k));
  st(p)[k] = get(p, k) + base * pct;
};
const syncDash = (p, gain = 1) => {
  p.maxDashCharges = st(p).maxDashCharges;
  p.dashCharges = Math.min(p.maxDashCharges, (p.dashCharges ?? 0) + gain);
};
export const LANCE_BASE = 0.9, LANCE_STEP = 0.55;     // 星の槍：突進ダメージ ×(BASE + STEP×Lv)
export const CHARGE_BASE = 0.5, CHARGE_STEP = 0.4;   // ためぎゅっ：溜めきった突進 +(BASE + STEP×Lv)
const pct = (v) => `${Math.round(v * 100)}%`;
/** 「+10% → +20%」形式。lv=0 のときは次の値だけ */
const step = (lv, f) => (lv <= 0 ? f(1) : `${f(lv)} → ${f(lv + 1)}`);

export const RARITY = {
  common: { label: 'ふつう', color: '#d9cdf5', weight: 10 },
  rare: { label: 'きらきら', color: '#a8d8ff', weight: 5 },
  evolution: { label: 'しんか', color: '#ffd98a', weight: 0 },
  fallback: { label: 'おまけ', color: '#f5c8d8', weight: 0 },
};

export const UPGRADES = [
  // ---------------- ふつう（基礎） ----------------
  {
    id: 'feather', kind: 'passive', name: 'ふかふか羽毛', rarity: 'common', maxLevel: 5, color: '#e9e2ff', icon: 'feather',
    desc: (lv) => `足どりがかるくなる。移動のはやさ ${step(lv, (l) => '+' + pct(l * 0.1))}`,
    apply: (p) => addPct(p, 'moveSpeed', 0.1),
  },
  {
    id: 'hug', kind: 'passive', name: 'ぎゅっとちから', rarity: 'common', maxLevel: 5, color: '#f5b5c8', icon: 'heart',
    desc: (lv) => `まくらを思いきり抱きしめる。突進ダメージ ${step(lv, (l) => '+' + pct(l * 0.25))}`,
    apply: (p) => addPct(p, 'dashDamage', 0.25),
  },
  {
    id: 'bigpillow', kind: 'passive', name: 'おおきなまくら', rarity: 'common', maxLevel: 4, color: '#cbb8f0', icon: 'pillow',
    desc: (lv) => `まくらがひとまわり大きく。突進のはば ${step(lv, (l) => '+' + pct(l * 0.3))}`,
    apply: (p) => addPct(p, 'dashWidth', 0.3),
  },
  {
    id: 'longdream', kind: 'passive', name: 'ながいゆめ', rarity: 'common', maxLevel: 4, color: '#bfe3ff', icon: 'comet',
    desc: (lv) => `ゆめの中ならどこまでも。突進のきょり ${step(lv, (l) => '+' + pct(l * 0.18))}`,
    apply: (p) => addPct(p, 'dashRange', 0.18),
  },
  {
    id: 'sheep', kind: 'passive', name: 'ひつじ数え', rarity: 'common', maxLevel: 5, color: '#fbf7ff', icon: 'sheep',
    desc: (lv) => `ひつじが1ぴき、2ひき… 突進のたまる時間 ${step(lv, (l) => '-' + pct(l * 0.12))}`,
    apply: (p) => {
      p._upBase ??= {};
      const base = (p._upBase.dashChargeTime ??= get(p, 'dashChargeTime'));
      st(p).dashChargeTime = Math.max(base * 0.25, get(p, 'dashChargeTime') - base * 0.12);
    },
  },
  {
    id: 'spare', kind: 'passive', name: 'よびのまくら', rarity: 'common', maxLevel: 3, color: '#e2d4ff', icon: 'pillow2',
    desc: (lv) => `まくらをもうひとつ。突進のストック ${step(lv, (l) => '+' + l)}`,
    apply: (p) => { add(p, 'maxDashCharges', 1); syncDash(p, 1); },
  },
  {
    id: 'veil', kind: 'passive', name: '星明かりのヴェール', rarity: 'common', maxLevel: 5, color: '#fff6d8', icon: 'star',
    desc: (lv) => `星明かりの最大 ${step(lv, (l) => '+' + l * 20)}（とったとき 20 回復）`,
    apply: (p) => { p.maxLight = (p.maxLight ?? 100) + 20; p.light = Math.min(p.maxLight, (p.light ?? 0) + 20); },
  },
  {
    id: 'lullaby', kind: 'passive', name: 'こもりうた', rarity: 'common', maxLevel: 5, color: '#cfe8ff', icon: 'note',
    desc: (lv) => `だれかの子守唄がきこえる。星明かり 毎秒 ${step(lv, (l) => '+' + (l * 0.6).toFixed(1))} 回復`,
    apply: (p) => add(p, 'regen', 0.6),
  },
  {
    id: 'net', kind: 'passive', name: '星あつめの網', rarity: 'common', maxLevel: 4, color: '#bfe3ff', icon: 'net',
    desc: (lv) => `星のかけらを引きよせる範囲 ${step(lv, (l) => '+' + pct(l * 0.5))}`,
    apply: (p) => addPct(p, 'magnet', 0.5),
  },
  {
    id: 'lantern', kind: 'passive', name: 'ほしぞらランタン', rarity: 'common', maxLevel: 4, color: '#ffe9a8', icon: 'lantern',
    desc: (lv) => `星明かりの照らす範囲 ${step(lv, (l) => '+' + pct(l * 0.12))}`,
    apply: (p) => addPct(p, 'lightRadiusMul', 0.12),
  },
  {
    id: 'wish', kind: 'passive', name: 'ながれぼしのおねがい', rarity: 'common', maxLevel: 5, color: '#fff6d8', icon: 'sparkle',
    desc: (lv) => `会心の確率 ${step(lv, (l) => '+' + pct(l * 0.08))}`,
    apply: (p) => add(p, 'critChance', 0.08),
  },
  {
    id: 'landing', kind: 'passive', name: 'ぽふんと着地', rarity: 'common', maxLevel: 4, color: '#e9dcff', icon: 'pillow',
    desc: (lv) => `着地の衝撃波がひろがる。はんい ${step(lv, (l) => '+' + pct(l * 0.25))}、押しかえし ${step(lv, (l) => '+' + pct(l * 0.2))}`,
    apply: (p) => { addPct(p, 'landRadius', 0.25); addPct(p, 'landKnockback', 0.2); },
  },
  {
    id: 'candy', kind: 'passive', name: 'とがった金平糖', rarity: 'common', maxLevel: 5, color: '#ffd1e0', icon: 'candy',
    desc: (lv) => `星のかけらのダメージ ${step(lv, (l) => '+' + pct(l * 0.3))}`,
    apply: (p) => addPct(p, 'shardDamage', 0.3),
  },

  // ---------------- きらきら（連鎖の核） ----------------
  {
    id: 'spill', kind: 'weapon', name: 'こぼれ星', rarity: 'rare', maxLevel: 4, color: '#ffe9a8', icon: 'shard',
    desc: (lv) => `まくらで払うたび、星のかけらがこぼれる ${step(lv, (l) => l + 'こ')}`,
    apply: (p) => add(p, 'shardsOnHit', 1),
  },
  {
    id: 'shower', kind: 'weapon', name: 'ほしくずシャワー', rarity: 'rare', maxLevel: 4, color: '#bfe3ff', icon: 'shower',
    desc: (lv) => `悪夢をたおすと星のかけらが飛びちる ${step(lv, (l) => l * 2 + 'こ')}`,
    apply: (p) => add(p, 'shardsOnKill', 2),
  },
  {
    id: 'konpeito', kind: 'passive', name: 'つらぬく金平糖', rarity: 'rare', maxLevel: 4, color: '#f5c8ff', icon: 'pierce',
    desc: (lv) => `星のかけらが悪夢をつらぬく ${step(lv, (l) => l + 'たい')}`,
    apply: (p) => add(p, 'shardPierce', 1),
  },
  {
    id: 'lost', kind: 'passive', name: 'まいごの流れ星', rarity: 'rare', maxLevel: 3, color: '#d4f0ff', icon: 'homing',
    desc: (lv) => `星のかけらが悪夢を追いかける。ゆうどう ${step(lv, (l) => 'Lv' + l)}`,
    apply: (p) => add(p, 'shardHoming', 3),
  },
  {
    id: 'pofu', kind: 'weapon', name: 'ぽふっと星屑', rarity: 'rare', maxLevel: 4, color: '#ffc8a8', icon: 'burst',
    desc: (lv) => `たおした悪夢が星屑になってはじける。爆発 ${step(lv, (l) => 'Lv' + l)}`,
    apply: (p) => add(p, 'explodeOnKill', 1),
  },
  {
    id: 'milk', kind: 'passive', name: 'あまいホットミルク', rarity: 'rare', maxLevel: 5, color: '#fff1e0', icon: 'milk',
    desc: (lv) => `悪夢をたおすたび 星明かり ${step(lv, (l) => '+' + (l * 0.4).toFixed(1))}`,
    apply: (p) => add(p, 'healOnKill', 0.4),
  },
  {
    id: 'warmth', kind: 'passive', name: '星屑のぬくもり', rarity: 'rare', maxLevel: 4, color: '#ffd9b0', icon: 'warm',
    desc: (lv) => `星屑の爆発が星明かりを分けてくれる。爆発ごと ${step(lv, (l) => '+' + (l * 0.5).toFixed(1))}`,
    apply: (p) => add(p, 'healOnExplode', 0.5),
  },
  {
    id: 'mofu', kind: 'weapon', name: 'モフのおともだち', rarity: 'rare', maxLevel: 4, color: '#fbf7ff', icon: 'mofu',
    desc: (lv) => `うさぎのモフがネムのまわりをくるくる守る ${step(lv, (l) => l + 'ひき')}`,
    apply: (p) => add(p, 'orbitals', 1),
  },
  {
    id: 'trail', kind: 'weapon', name: 'ねがえりの残光', rarity: 'rare', maxLevel: 4, color: '#cbb8f0', icon: 'trail',
    desc: (lv) => `突進の軌跡が星の帯になって残る。残光 ${step(lv, (l) => 'Lv' + l)}`,
    apply: (p) => add(p, 'afterimage', 1),
  },
  {
    id: 'meteor', kind: 'weapon', name: 'おやすみ流星群', rarity: 'rare', maxLevel: 4, color: '#a8d8ff', icon: 'bolt',
    desc: (lv) => `流れ星が悪夢から悪夢へ跳ねる。連鎖 ${step(lv, (l) => 'Lv' + l)}`,
    apply: (p) => add(p, 'chainLightning', 1),
  },
  {
    id: 'cozy', kind: 'passive', name: 'ゆめごこち', rarity: 'rare', maxLevel: 5, color: '#f5b5c8', icon: 'combo',
    desc: (lv) => `コンボがつづくほど強くなる。10コンボごとダメージ ${step(lv, (l) => '+' + l * 5 + '%')}（100コンボまで）`,
    apply: (p) => add(p, 'comboDamage', 0.05),
  },
  {
    id: 'thud', kind: 'weapon', name: 'まくらドスン', rarity: 'rare', maxLevel: 4, color: '#ffd9e6', icon: 'burst',
    desc: (lv) => `着地でまくらを思いきり叩きつける。衝撃波のダメージ ${step(lv, (l) => '突進の ' + pct(0.5 + l * 0.4))}`,
    apply: (p) => { add(p, 'landDamage', 0.4); addPct(p, 'landKnockback', 0.1); },
  },
  {
    id: 'yumeutsutsu', kind: 'passive', name: 'ゆめうつつ', rarity: 'rare', maxLevel: 4, color: '#e8d4ff', icon: 'eye',
    desc: (lv) => `一瞬だけぱちっと目がさめる。会心ダメージ ${step(lv, (l) => '+' + pct(l * 0.5))}`,
    apply: (p) => add(p, 'critMult', 0.5),
  },

  // ---------------- 単体火力（強敵・ボス向け） ----------------
  {
    id: 'lance', kind: 'weapon', name: 'つらぬく一撃', rarity: 'rare', maxLevel: 4, color: '#e8d4ff', icon: 'pierce',
    desc: (lv) => `突進のおわりに、いちばん大きな悪夢へ 星の槍がとぶ。ダメージ ${step(lv, (l) => '突進の ' + pct(LANCE_BASE + LANCE_STEP * l))}`,
    apply: (p) => add(p, 'lance', 1),
  },
  {
    id: 'charge', kind: 'weapon', name: 'ためぎゅっ', rarity: 'rare', maxLevel: 4, color: '#ffe0f0', icon: 'heart',
    desc: (lv) => `止まっているあいだ まくらをぎゅっと溜める。溜めきった突進のダメージ ${step(lv, (l) => '+' + pct(CHARGE_BASE + CHARGE_STEP * l))}`,
    apply: (p) => add(p, 'charge', 1),
  },
  {
    id: 'hunter', kind: 'passive', name: 'おおものねらい', rarity: 'common', maxLevel: 4, color: '#ffc8d8', icon: 'eye',
    desc: (lv) => `強敵とボスへのダメージ ${step(lv, (l) => '+' + pct(l * 0.25))}`,
    apply: (p) => add(p, 'bigDamage', 0.25),
  },

  // ---------------- しんか（わざを最大＋相方のおまもりを所持で解放。わざの枠ごと進化する） ----------------
  {
    id: 'evo_mofuparade', kind: 'weapon', name: 'モフモフ大行進', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'mofu',
    base: 'mofu', partner: 'hug',
    desc: () => 'モフのなかまが大集合！ モフ +3ひき、突進ダメージ +50%',
    apply: (p) => { add(p, 'orbitals', 3); addPct(p, 'dashDamage', 0.5); },
  },
  {
    id: 'evo_pillowfight', kind: 'weapon', name: 'ほしふる夜のまくら投げ', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'shower',
    base: 'shower', partner: 'konpeito',
    desc: () => '星のかけらが雨のように！ 撃破時かけら +4こ、つらぬき +2、ゆうどう強化',
    apply: (p) => { add(p, 'shardsOnKill', 4); add(p, 'shardPierce', 2); add(p, 'shardHoming', 3); },
  },
  {
    id: 'evo_supernova', kind: 'weapon', name: 'ねぼすけ超新星', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'burst',
    base: 'pofu', partner: 'warmth',
    desc: () => 'はじける星屑が超新星に！ 爆発 +3Lv、爆発ごとの回復 +1',
    apply: (p) => { add(p, 'explodeOnKill', 3); add(p, 'healOnExplode', 1); },
  },
  {
    id: 'evo_milkyway', kind: 'weapon', name: '天の川ねがえり', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'trail',
    base: 'trail', partner: 'spare',
    desc: () => 'ねがえりで天の川をえがく。残光 +2Lv、突進ストック +2、たまる時間 -40%',
    apply: (p) => {
      add(p, 'afterimage', 2); add(p, 'maxDashCharges', 2); syncDash(p, 2);
      st(p).dashChargeTime = get(p, 'dashChargeTime') * 0.6;
    },
  },
  {
    id: 'evo_princess', kind: 'weapon', name: 'ねむりひめの流星雨', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'bolt',
    base: 'meteor', partner: 'wish',
    desc: () => '願いが流星雨になって降りそそぐ。連鎖 +3Lv、会心ダメージ +100%',
    apply: (p) => { add(p, 'chainLightning', 3); add(p, 'critMult', 1); },
  },
  {
    id: 'evo_dreamland', kind: 'weapon', name: 'ずっとおやすみの国', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'moon',
    base: 'spill', partner: 'milk',
    desc: () => 'こぼれる星がふかふかの夢に。払うたびのかけら +2こ、星明かり最大 +40、撃破回復 +1',
    apply: (p) => { add(p, 'shardsOnHit', 2); p.maxLight = (p.maxLight ?? 100) + 40; p.light = (p.light ?? 0) + 40; add(p, 'healOnKill', 1); },
  },
  {
    id: 'evo_bigthud', kind: 'weapon', name: 'ふかふか大着地', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'pillow',
    base: 'thud', partner: 'landing',
    desc: () => '着地のたびに夢がゆれる。衝撃波のはんい +60%、ダメージ 突進の +80%',
    apply: (p) => { addPct(p, 'landRadius', 0.6); add(p, 'landDamage', 0.8); },
  },
  {
    id: 'evo_comet', kind: 'weapon', name: 'ほうき星のひと突き', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'comet',
    base: 'lance', partner: 'hunter',
    desc: () => '星の槍がほうき星に。槍が 2本になる',
    apply: (p) => { add(p, 'lanceCount', 1); },   // 強敵・ボス +15% は外した（狙えば毎回届くので、ボスが 60 秒を切らないように）
  },
  {
    id: 'evo_dozestrike', kind: 'weapon', name: 'まどろみの一閃', rarity: 'evolution', maxLevel: 1, color: '#ffd98a', icon: 'sparkle',
    base: 'charge', partner: 'sheep',
    desc: () => '溜めがあっという間に。溜まる速さ 2倍、溜めた突進は会心になる',
    apply: (p) => { add(p, 'chargeRate', 1); add(p, 'chargeCrit', 1); },
  },
];

// 全部とりきった後の「おまけ」（何度でもとれる）
export const FALLBACKS = [
  {
    id: 'fb_milk', name: 'ホットミルク', rarity: 'fallback', maxLevel: Infinity, color: '#fff1e0', icon: 'milk',
    desc: () => 'ふーふーして飲む。星明かりを 50% 回復',
    apply: (p) => { p.light = Math.min(p.maxLight ?? 100, (p.light ?? 0) + (p.maxLight ?? 100) * 0.5); },
  },
  {
    id: 'fb_star', name: 'おほしさまの欠片', rarity: 'fallback', maxLevel: Infinity, color: '#fff6d8', icon: 'star',
    desc: () => '星明かりの最大 +10、全回復',
    apply: (p) => { p.maxLight = (p.maxLight ?? 100) + 10; p.light = p.maxLight; },
  },
  {
    id: 'fb_hug', name: 'もういっかいぎゅっ', rarity: 'fallback', maxLevel: Infinity, color: '#f5b5c8', icon: 'heart',
    desc: () => '突進ダメージ +10%',
    apply: (p) => { st(p).dashDamage = get(p, 'dashDamage') * 1.1; },
  },
];

export const ALL_UPGRADES = [...UPGRADES, ...FALLBACKS];
const BY_ID = Object.fromEntries(ALL_UPGRADES.map((u) => [u.id, u]));
export function getUpgrade(id) { return BY_ID[id]; }

const levelOf = (game, id) => game.upgradeLevels?.[id] || 0;

// ---- 進化のレシピ ------------------------------------------------------------
/** 進化：わざ（base）を最大 ＋ おまもり（partner）を所持。requires は互換用に自動で作る */
for (const u of UPGRADES) {
  if (u.rarity === 'evolution' && u.base) u.requires = { [u.base]: BY_ID[u.base].maxLevel, [u.partner]: 1 };
}
/** わざ id → その進化 */
export const EVO_OF = Object.fromEntries(UPGRADES.filter((u) => u.rarity === 'evolution' && u.base).map((u) => [u.base, u]));
/** おまもり id → それを相方にする進化の一覧 */
export const EVO_PARTNER_OF = {};
for (const e of Object.values(EVO_OF)) (EVO_PARTNER_OF[e.partner] ??= []).push(e);
/** 枠の種類：'weapon'（わざ）| 'passive'（おまもり） */
export const kindOf = (u) => (u.kind === 'weapon' ? 'weapon' : 'passive');
export const KIND_LABEL = { weapon: 'わざ', passive: 'おまもり' };
/** 「Aを最大＋Bを所持で進化」の短い説明 */
export function evoRecipeText(evo) {
  const b = BY_ID[evo.base], p = BY_ID[evo.partner];
  return `『${b.name}』Lv${b.maxLevel} ＋『${p.name}』で『${evo.name}』`;
}

export function requirementsMet(game, u) {
  if (!u.requires) return true;
  return Object.entries(u.requires).every(([id, lv]) => levelOf(game, id) >= lv);
}

/**
 * 戦闘中のレベルアップ（その戦闘だけの一時強化）の重み。
 * game.permLevels（ランの永続ビルド）にあるものは出やすく＝ビルドの方向で無双できる。
 */
function weightOf(game, u) {
  const lv = levelOf(game, u.id);
  let w = RARITY[u.rarity]?.weight ?? 5;
  if (lv > 0) w *= 1.6;
  if (game.permLevels?.[u.id]) w *= 1.6;
  // 序盤（Lv5 まで）はきらきらを少し控えめ、以降は増やす
  if (u.rarity === 'rare') w *= (game.stats?.level ?? 1) < 5 ? 0.8 : 1.25;
  return w;
}

export function weightedPick(list, weights, rnd = Math.random) {
  let total = 0;
  for (const w of weights) total += w;
  let r = rnd() * total;
  for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return list.length - 1;
}

/** 戦闘中のレベルアップ候補（進化は出ない：進化は永続ビルドで起きる） */
export function rollUpgrades(game, n = 3) {
  const avail = UPGRADES.filter((u) => u.rarity !== 'evolution' && levelOf(game, u.id) < u.maxLevel);
  const out = [];
  const pool = avail.slice();
  const weights = pool.map((u) => weightOf(game, u));
  while (out.length < n && pool.length) {
    const i = weightedPick(pool, weights);
    out.push(pool[i]);
    pool.splice(i, 1); weights.splice(i, 1);
  }
  // 全部上限ならおまけ
  const fb = FALLBACKS.slice();
  while (out.length < n && fb.length) out.push(fb.shift());
  return out;
}

/** 強化を 1 段階かける（戦闘中のレベルアップ・ビルドの組み立ての両方） */
export function applyUpgrade(game, u, quiet = false) {
  const lv = levelOf(game, u.id) + 1;
  game.upgradeLevels[u.id] = lv;
  const p = game.player;
  st(p);
  u.apply(p, game, lv);
  if (typeof p.maxDashCharges === 'number' && st(p).maxDashCharges != null) p.maxDashCharges = st(p).maxDashCharges;
  if (!quiet) game.ui?.onUpgradeApplied?.(u, lv);
}
