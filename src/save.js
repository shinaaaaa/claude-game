// 記録の保存（localStorage）。プライベートモード等で使えなくても落ちないようにする。
const KEY = 'nemu-stardust-save';
const RUN_KEY = 'nemu-stardust-run';   // 進行中のラン（マスの合間で中断・再開）
const VERSION = 1;

/** おもいで（ギャラリー）：表情ごとの解放条件 */
export const MEMORIES = [
  { id: 'sleepy', title: 'まどろみ', cond: 'はじめから', line: '…ふぁ。まだ、眠いの…' },
  { id: 'teary', title: 'ほどけた夢', cond: 'はじめて 目が覚める', line: '…ちょっとだけ、くやしいな' },
  { id: 'pout', title: 'また来たの？', cond: 'ゆめを 3回 見る', line: 'ねぇ…そんなに、わたしに会いたいの？' },
  { id: 'smile', title: '星屑の舞', cond: '1回のゆめで 悪夢を 100体 はらう', line: 'ふふ…見とれてたでしょ' },
  { id: 'surprised', title: '夜喰い月', cond: '夜喰い月に 出会う', line: '…あんなに大きいなんて、聞いてない' },
  { id: 'awake', title: 'ぱちっ', cond: '100 コンボを つなぐ', line: '…いまのわたし、ちょっと本気だったよ' },
  { id: 'happy', title: 'おはよう', cond: '夜明けを むかえる', line: 'ねぇ…ごほうび、くれる？' },
];

const defaults = () => ({
  v: VERSION,
  bestTime: 0, bestKills: 0, bestCombo: 0, bestLevel: 0,
  victories: 0, runs: 0, totalKills: 0,
  unlocked: { sleepy: true },
  seen: { sleepy: true }, // ギャラリーで見たもの（NEW 表示用）
  muted: false,
  // 設定：hand = 'right'（右手で持つ：一時停止は左下）| 'left'。timing = 'normal' | 'easy'（判定 ×1.5）| 'auto'（いつも成功）
  settings: { hand: 'right', timing: 'normal' },
  // ヒントを出した回数（ゆっくりすぎるスワイプ など）
  hints: { slowFlick: 0 },
});

let data = null;

function storage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function loadSave() {
  if (data) return data;
  data = defaults();
  try {
    const raw = storage()?.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object' && d.v === VERSION) {
        for (const k of Object.keys(data)) {
          if (k === 'unlocked' || k === 'seen' || k === 'settings' || k === 'hints') Object.assign(data[k], d[k] || {});
          else if (typeof d[k] === typeof data[k]) data[k] = d[k];
        }
      }
    }
  } catch { /* 壊れたデータ・使えない storage は無視 */ }
  return data;
}

export function writeSave() {
  try { storage()?.setItem(KEY, JSON.stringify(loadSave())); } catch { /* noop */ }
}

export function setMutedSetting(b) { loadSave().muted = !!b; writeSave(); }
export function setSetting(k, v) { loadSave().settings[k] = v; writeSave(); }
/** ヒントの回数を 1 ふやす。戻り値＝ふやす前の回数 */
export function bumpHint(k) { const h = loadSave().hints; const n = h[k] || 0; h[k] = n + 1; writeSave(); return n; }

export function markSeen(id) {
  const d = loadSave();
  if (d.unlocked[id] && !d.seen[id]) { d.seen[id] = true; writeSave(); }
}
export function hasUnseen() {
  const d = loadSave();
  return MEMORIES.some((m) => d.unlocked[m.id] && !d.seen[m.id]);
}

/**
 * 1回のゆめの結果を記録する。
 * @returns {{newRecords:{time:boolean,kills:boolean,combo:boolean}, anyRecord:boolean, firstVictory:boolean,
 *   unlocks:string[], prev:object, victory:boolean}}
 */
export function recordRun(game, victory) {
  const d = loadSave();
  // ラン（一夜）なら一夜ぶんの合計、そうでなければ 1 戦ぶん
  const rs = game.run?.stats;
  const s = rs ? { kills: rs.kills, maxCombo: rs.maxCombo, level: rs.maxLevel, bossSpawned: game.stats?.bossSpawned || rs.bossSeen } : (game.stats || {});
  const time = rs ? rs.time : (game.time || 0), kills = s.kills || 0, combo = s.maxCombo || 0;
  const prev = { bestTime: d.bestTime, bestKills: d.bestKills, bestCombo: d.bestCombo, runs: d.runs, victories: d.victories };
  const hadPlayed = d.runs > 0;
  // 初回プレイは「記録更新」扱いにしない（何でも NEW になってしまうので）
  const newRecords = {
    time: hadPlayed && time > d.bestTime + 0.5,
    kills: hadPlayed && kills > d.bestKills,
    combo: hadPlayed && combo > d.bestCombo,
  };
  d.bestTime = Math.max(d.bestTime, time);
  d.bestKills = Math.max(d.bestKills, kills);
  d.bestCombo = Math.max(d.bestCombo, combo);
  d.bestLevel = Math.max(d.bestLevel, s.level || 1);
  d.runs++;
  d.totalKills += kills;
  if (victory) d.victories++;

  const want = {
    teary: !victory,
    pout: d.runs >= 3,
    smile: kills >= 100,
    surprised: !!s.bossSpawned,
    awake: combo >= 100,
    happy: !!victory,
  };
  const unlocks = [];
  for (const m of MEMORIES) if (want[m.id] && !d.unlocked[m.id]) { d.unlocked[m.id] = true; unlocks.push(m.id); }
  writeSave();
  return {
    newRecords, anyRecord: newRecords.time || newRecords.kills || newRecords.combo,
    firstVictory: !!victory && prev.victories === 0, unlocks, prev, victory: !!victory,
    time, kills, combo, runs: d.runs,
  };
}

// ---- 進行中のラン（src/run.js の run をそのまま JSON で） -----------------------------
export function saveRunData(text) { try { storage()?.setItem(RUN_KEY, text); } catch { /* noop */ } }
export function loadRunData() { try { return storage()?.getItem(RUN_KEY) || null; } catch { return null; } }
export function clearRunData() { try { storage()?.removeItem(RUN_KEY); } catch { /* noop */ } }
