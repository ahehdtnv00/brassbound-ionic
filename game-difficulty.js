// Difficulty changes forgiveness, not the shape of a jump or a puzzle's answer.
export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({ id: 'easy', label: '쉬움', description: '덜 아프게, 천천히 익히기', damageMultiplier: .5, hurtInvulnerability: 1.45, parryWindow: .24, exposureMultiplier: 1.55, enemyWindup: 1.4, enemyRecovery: 1.5, dashCooldown: .58 }),
  normal: Object.freeze({ id: 'normal', label: '중간', description: '읽고 피하고, 틈을 노리기', damageMultiplier: 1, hurtInvulnerability: 1.15, parryWindow: .21, exposureMultiplier: 1.2, enemyWindup: 1.12, enemyRecovery: 1.2, dashCooldown: .66 }),
  hard: Object.freeze({ id: 'hard', label: '어려움', description: '짧은 틈에도 정확하게', damageMultiplier: 1, hurtInvulnerability: .8, parryWindow: .16, exposureMultiplier: 1, enemyWindup: 1, enemyRecovery: 1, dashCooldown: .72 }),
});

export const normaliseDifficulty = value => Object.hasOwn(DIFFICULTIES, value) ? value : 'normal';
export const getDifficulty = value => DIFFICULTIES[normaliseDifficulty(value)];

export const WORKSHOP_ITEMS = Object.freeze([
  Object.freeze({ id: 'repair', label: '수리 키트', description: 'H로 체력 2칸 회복', cost: 3 }),
  Object.freeze({ id: 'capacitor', label: '방호판', description: '다음 공격 1회 방어 · 낙사 제외', cost: 4 }),
  Object.freeze({ id: 'heart', label: '장갑 보강', description: '최대 체력 1칸 증가 · 최대 8칸', cost: 6 }),
]);
