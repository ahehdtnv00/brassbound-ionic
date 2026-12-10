// A run carries resources across rooms. Checkpoints are snapshots, never heals.
const integer = (value, fallback, low, high) => Number.isFinite(value) ? Math.max(low, Math.min(high, Math.floor(value))) : fallback;

export function normaliseRunState(value = {}, defaultMaxHp = 5) {
  const maxHp = integer(value.maxHp, defaultMaxHp, 1, 12);
  return {
    hp: integer(value.hp, maxHp, 0, maxHp), maxHp,
    repairKits: integer(value.repairKits, 0, 0, 99),
    capacitors: integer(value.capacitors, 0, 0, 99),
    claimedRewards: [...new Set((Array.isArray(value.claimedRewards) ? value.claimedRewards : []).filter(id => typeof id === 'string').slice(0, 200))],
  };
}

export function cloneRunState(value, defaultMaxHp = 5) {
  return normaliseRunState(value, defaultMaxHp);
}
