// A run carries resources across rooms. Earned parts have unique pickup IDs so
// a retry cannot mint money. Half-heart HP is deliberate: death restores 50%.
import { normaliseDifficulty } from './game-difficulty.js?v=5.1.0';
const integer = (value, fallback, low, high) => Number.isFinite(value) ? Math.max(low, Math.min(high, Math.floor(value))) : fallback;
const ids = value => [...new Set((Array.isArray(value) ? value : []).filter(id => typeof id === 'string' && id.length < 160).slice(0, 500))];

export function normaliseRunState(value = {}, defaultMaxHp = 5) {
  const maxHp = integer(value.maxHp, defaultMaxHp, 1, 12);
  return {
    hp: Number.isFinite(value.hp) ? Math.max(0, Math.min(maxHp, Math.round(value.hp * 2) / 2)) : maxHp, maxHp,
    difficulty: normaliseDifficulty(value.difficulty),
    repairKits: integer(value.repairKits, 0, 0, 99),
    capacitors: integer(value.capacitors, 0, 0, 99),
    parts: integer(value.parts, 0, 0, 999),
    purchases: integer(value.purchases, 0, 0, 999),
    resourceRevision: integer(value.resourceRevision, 0, 0, 1_000_000_000),
    claimedParts: ids(value.claimedParts),
    seenCinematics: ids(value.seenCinematics),
    bossProgress: Object.fromEntries(Object.entries(value.bossProgress && typeof value.bossProgress === 'object' ? value.bossProgress : {}).filter(([id, phase]) => id.length < 160 && Number.isFinite(phase)).slice(0, 40).map(([id, phase]) => [id, integer(phase, 1, 1, 3)])),
    claimedRewards: ids(value.claimedRewards),
  };
}

export function cloneRunState(value, defaultMaxHp = 5) {
  return normaliseRunState(value, defaultMaxHp);
}
