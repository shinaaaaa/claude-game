// STUB — to be implemented by progression/UI agent
export const UPGRADES = [
  { id: 'damage', name: '火力', desc: 'ダメージ+20%', maxLevel: 5, color: '#f84', apply: (p) => { p.stats.damage *= 1.2; } },
  { id: 'rate', name: '連射', desc: '発射速度+15%', maxLevel: 5, color: '#ff4', apply: (p) => { p.stats.fireRate *= 1.15; } },
  { id: 'speed', name: '疾風', desc: '移動速度+10%', maxLevel: 5, color: '#4f8', apply: (p) => { p.stats.moveSpeed *= 1.1; } },
];
export function rollUpgrades(game, n = 3) { return UPGRADES.filter((u) => (game.upgradeLevels[u.id] || 0) < u.maxLevel).slice(0, n); }
export function applyUpgrade(game, u) { const lv = (game.upgradeLevels[u.id] || 0) + 1; game.upgradeLevels[u.id] = lv; u.apply(game.player, game, lv); }
