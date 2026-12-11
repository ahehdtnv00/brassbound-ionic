// BRASSBOUND — authored rooms. Every rectangle uses its centre position.
// The main route remains playable without collecting the six optional cores.
const bounds = width => [
  { id: 'wall-left', x: -35, y: 450, w: 70, h: 900, kind: 'stone' },
  { id: 'wall-right', x: width + 35, y: 450, w: 70, h: 900, kind: 'stone' },
];
const floor = (id, left, right, top = 620) => ({ id, x: (left + right) / 2, y: top + 100, w: right - left, h: 200, kind: 'stone' });
const pit = (id, left, right) => ({ id, x: (left + right) / 2, y: 838, w: right - left, h: 88, kind: 'embers' });
const lamp = (id, x, y = 565) => ({ id, x, y, w: 74, h: 105 });
const core = (id, x, y) => ({ id, x, y, r: 19 });

export const LEVELS = [
  {
    id: 'gatehouse', name: '시계탑 입구', subtitle: 'THE GATEHOUSE',
    description: '멈춘 탑 안에 아직 작은 불빛이 남아 있습니다.',
    hint: 'A·D로 이동하고 Space로 점프하세요. 황동 고리를 누른 채 매달렸다가 놓으면 날아갑니다.',
    objective: '푸른 출구까지 이동하세요',
    theme: 'amber', accent: '#e8b869', width: 2200, height: 900,
    spawn: { x: 130, y: 564 }, parTime: 75,
    solids: [
      ...bounds(2200),
      floor('g1-floor-a', 0, 620),
      { id: 'g1-first-step', x: 380, y: 580, w: 100, h: 80, kind: 'metal' },
      floor('g1-floor-b', 860, 1100),
      floor('g1-floor-c', 1320, 1620),
      floor('g1-floor-d', 1840, 2200),
    ],
    props: [],
    anchors: [
      { id: 'g1-anchor-a', x: 738, y: 310 },
      { id: 'g1-anchor-b', x: 1210, y: 285 },
      { id: 'g1-anchor-c', x: 1730, y: 310 },
    ],
    hazards: [pit('g1-pit-a', 620, 860), pit('g1-pit-b', 1100, 1320), pit('g1-pit-c', 1620, 1840)],
    collectibles: [core('g1-core-a', 738, 460), core('g1-core-b', 1210, 447), core('g1-core-c', 1930, 548)],
    checkpoints: [lamp('g1-check-a', 976), lamp('g1-check-b', 1450)],
    plates: [], doors: [],
    exit: { id: 'g1-exit', x: 2080, y: 545, w: 94, h: 150 },
    tutorials: [
      { x: 170, y: 500, text: 'A · D 이동     SPACE 점프', kind: 'move' },
      { x: 580, y: 445, text: '황동 고리를 누른 채 매달리기', kind: 'grapple' },
      { x: 960, y: 466, text: '놓는 순간의 속도로 날아갑니다', kind: 'release' },
    ],
    scenery: [
      { kind: 'gear', x: 250, y: 390, r: 105 },
      { kind: 'gear', x: 1530, y: 255, r: 175 },
      { kind: 'pipe', x: 2030, y: 320, h: 310 },
    ],
  },
  {
    id: 'counterweight', name: '저울의 방', subtitle: 'THE COUNTERWEIGHT',
    description: '문은 힘으로 열리지 않습니다. 알맞은 무게를 남겨 두세요.',
    hint: '금속 상자를 갈고리로 끌어 황동 압력판 위에 놓으세요. 갈고리를 놓으면 문이 열린 채 유지됩니다.',
    objective: '상자의 무게로 관문을 여세요',
    theme: 'verdigris', accent: '#9fc9b9', width: 2240, height: 900,
    spawn: { x: 130, y: 564 }, parTime: 100,
    solids: [
      ...bounds(2240),
      floor('g2-floor-a', 0, 1490),
      floor('g2-floor-b', 1720, 2240),
      { id: 'g2-door-lintel', x: 1040, y: 392, w: 760, h: 64, kind: 'metal' },
      { id: 'g2-final-step', x: 1940, y: 590, w: 100, h: 60, kind: 'stone' },
    ],
    props: [
      { id: 'g2-weight', kind: 'crate', x: 740, y: 586, w: 64, h: 68, mass: 6, magnetic: true },
    ],
    anchors: [
      { id: 'g2-anchor-a', x: 1605, y: 300 },
      { id: 'g2-anchor-b', x: 2020, y: 275 },
    ],
    plates: [{ id: 'g2-plate', x: 874, y: 625, w: 160, h: 10, minMass: 4, doorId: 'g2-door' }],
    doors: [{ id: 'g2-door', x: 1085, y: 518, w: 48, h: 204, plateId: 'g2-plate' }],
    hazards: [pit('g2-pit', 1490, 1720)],
    collectibles: [core('g2-core-a', 874, 535), core('g2-core-b', 1605, 446), core('g2-core-c', 1990, 480)],
    checkpoints: [lamp('g2-check-a', 1270), lamp('g2-check-b', 1800)],
    exit: { id: 'g2-exit', x: 2120, y: 545, w: 94, h: 150 },
    tutorials: [
      { x: 480, y: 450, text: '상자를 누른 채 끌어당기세요', kind: 'weight' },
      { x: 875, y: 340, text: '무게를 남겨 두고 지나가세요', kind: 'plate' },
      { x: 1380, y: 470, text: 'W 감기 · S 풀기', kind: 'reel' },
    ],
    scenery: [
      { kind: 'gear', x: 260, y: 240, r: 155 },
      { kind: 'gear', x: 1110, y: 210, r: 115 },
      { kind: 'pipe', x: 1810, y: 290, h: 330 },
    ],
  },
  {
    id: 'pendulums', name: '진자의 회랑', subtitle: 'THE PENDULUM HALL',
    description: '발아래의 세계도 함께 움직입니다. 흔들림을 다음 도약에 실어 보세요.',
    hint: '매달린 발판은 몸의 무게로 기울어집니다. 고리에 매달려 균형을 잡고 다음 발판으로 건너가세요.',
    objective: '움직이는 발판을 건너세요',
    theme: 'smoke', accent: '#b9b8da', width: 2440, height: 900,
    spawn: { x: 130, y: 564 }, parTime: 110,
    solids: [
      ...bounds(2440),
      floor('g3-floor-a', 0, 520),
      floor('g3-floor-b', 850, 1080, 600),
      floor('g3-floor-c', 1530, 1790, 600),
      floor('g3-floor-d', 2130, 2440),
    ],
    props: [
      { id: 'g3-suspended-a', kind: 'plank', x: 665, y: 582, w: 180, h: 22, mass: 5, magnetic: true, pivot: { x: 665, y: 237 }, length: 345 },
      { id: 'g3-suspended-b', kind: 'plank', x: 1310, y: 580, w: 260, h: 24, mass: 7, magnetic: true, pivot: { x: 1310, y: 245 }, length: 335 },
      { id: 'g3-counter-pendulum', kind: 'pendulum', x: 1180, y: 510, r: 34, mass: 10, magnetic: true, pivot: { x: 1225, y: 180 }, length: 333 },
      { id: 'g3-suspended-c', kind: 'plank', x: 1960, y: 578, w: 160, h: 22, mass: 5, magnetic: true, pivot: { x: 1960, y: 250 }, length: 328 },
    ],
    anchors: [
      { id: 'g3-anchor-a', x: 665, y: 237 },
      { id: 'g3-anchor-b', x: 1310, y: 245 },
      { id: 'g3-anchor-c', x: 1960, y: 250 },
    ],
    plates: [], doors: [],
    hazards: [pit('g3-pit-a', 520, 850), pit('g3-pit-b', 1080, 1530), pit('g3-pit-c', 1790, 2130)],
    collectibles: [core('g3-core-a', 690, 477), core('g3-core-b', 1330, 470), core('g3-core-c', 1975, 443)],
    checkpoints: [lamp('g3-check-a', 970, 545), lamp('g3-check-b', 1660, 545)],
    exit: { id: 'g3-exit', x: 2320, y: 545, w: 94, h: 150 },
    tutorials: [
      { x: 420, y: 470, text: '기울어지는 발판, 움직이는 무게', kind: 'balance' },
      { x: 950, y: 455, text: '고리에 매달리면 흔들림을 넘을 수 있어요', kind: 'swing' },
    ],
    scenery: [
      { kind: 'gear', x: 310, y: 280, r: 165 },
      { kind: 'gear', x: 1730, y: 205, r: 145 },
      { kind: 'pipe', x: 2350, y: 300, h: 320 },
    ],
  },
  {
    id: 'heart', name: '마지막 태엽', subtitle: 'THE CLOCKWORK HEART',
    description: '꺼진 도시 위에서, 마지막 심장이 다시 뛸 때까지.',
    hint: '틈을 향해 점프하며 황동 고리를 잡으세요. W로 줄을 조금 감으면 더 높이 올라갑니다. 다음 발판 위에서 놓으세요.',
    objective: '시계탑의 심장을 깨우세요',
    theme: 'heart', accent: '#b8e4d0', width: 2600, height: 900,
    spawn: { x: 130, y: 564 }, parTime: 100,
    solids: [
      ...bounds(2600),
      floor('g4-floor-a', 0, 580),
      floor('g4-floor-b', 930, 1610),
      floor('g4-floor-c', 1970, 2600),
      { id: 'g4-middle-step', x: 1260, y: 575, w: 120, h: 90, kind: 'metal' },
      { id: 'g4-heart-step-a', x: 2230, y: 590, w: 130, h: 60, kind: 'stone' },
      { id: 'g4-heart-step-b', x: 2440, y: 550, w: 260, h: 140, kind: 'stone' },
    ],
    props: [
      { id: 'g4-loose-beam', kind: 'plank', x: 2090, y: 609, w: 145, h: 20, mass: 4, magnetic: true },
    ],
    anchors: [
      { id: 'g4-anchor-a', x: 750, y: 260 },
      { id: 'g4-anchor-b', x: 1790, y: 220 },
      { id: 'g4-anchor-c', x: 2380, y: 230 },
    ],
    plates: [], doors: [],
    hazards: [pit('g4-pit-a', 580, 930), pit('g4-pit-b', 1610, 1970)],
    collectibles: [core('g4-core-a', 750, 430), core('g4-core-b', 1260, 460), core('g4-core-c', 1790, 420)],
    checkpoints: [lamp('g4-check-a', 1080), lamp('g4-check-b', 2070)],
    exit: { id: 'g4-exit', x: 2450, y: 420, w: 100, h: 130 },
    tutorials: [
      { x: 460, y: 466, text: '속도를 싣고, 가장 멀리', kind: 'final-swing' },
      { x: 1120, y: 465, text: '남은 태엽을 깨우러 갑니다', kind: 'final' },
    ],
    scenery: [
      { kind: 'gear', x: 210, y: 240, r: 190 },
      { kind: 'gear', x: 1430, y: 220, r: 180 },
      { kind: 'heart', x: 2450, y: 325, r: 90 },
    ],
  },
];

// Extended expedition: three authored encounters per room, with lanterns
// between trials. New machinery is introduced on safe ground before combining.
const step = (id, x, w, top, bottom = 620) => ({ id, x, y: (top + bottom) / 2, w, h: bottom - top, kind: 'metal' });
const checkpoint = (id, x, top = 620) => lamp(id, x, top - 55);
const anchor = (id, x, y = 300) => ({ id, x, y });
const belt = (id, left, right, speed, top = 620) => ({ id, x: (left + right) / 2, y: top + 10, w: right - left, h: 20, speed });
const lever = (id, x, top = 620, radius = 95) => ({ id, x, y: top - 40, radius, initial: false });
const bridge = (prefix, left, right, top = 620, breakAfter = .9) => {
  const count = Math.ceil((right - left) / 95), w = (right - left) / count;
  return Array.from({ length: count }, (_, n) => ({ id: `${prefix}-${n + 1}`, x: left + w * (n + .5), y: top + 10, w: w - 2, h: 20, breakAfter }));
};
const gate = (id, x, top, leverId) => ({ id, x, y: top - 102, w: 48, h: 204, leverId });
const lintel = (id, x, top = 620, w = 260) => ({ id, x, y: top - 236, w, h: 64, kind: 'metal' });
const lockedHead = (id, x, top = 620) => ({ id, x, y: (top - 384) / 2, w: 140, h: top - 24, kind: 'metal' });
const lift = (id, x, leverId, travel = -200, period = 7) => ({ id, x, y: 632, w: 180, h: 24, axis: 'y', travel, period, phase: 0, leverId, magnetic: false });
const section = (name, from, to, hint) => ({ name, from, to, hint });

Object.assign(LEVELS[0], {
  width: 3600, music: 'title', difficulty: '입문', parTime: 120, objective: '탑의 첫 관문을 여세요',
  sections: [section('첫 도약', 0, 1250, 'Space로 뛰고, 황동 고리를 잡았다 놓으세요.'), section('잠든 기계', 1250, 2250, '레버 가까이에서 F. 벨트의 흐름을 따라가세요.'), section('오래된 다리', 2250, 3600, '금이 간 발판에서는 오래 머물지 마세요.')],
  solids: [
    ...bounds(3600), floor('g1-floor-a', 0, 620), step('g1-first-step', 380, 100, 540), floor('g1-floor-b', 860, 1770), lintel('g1-gate-lintel', 1610),
    floor('g1-training-catch', 620, 860, 720), step('g1-training-return-left', 650, 60, 660, 720), step('g1-training-return-right', 830, 60, 660, 720),
    floor('g1-belt-under', 1770, 2190, 660), floor('g1-floor-c', 2190, 2350), floor('g1-safe-underbridge', 2350, 2650, 700),
    floor('g1-floor-d', 2650, 2900), floor('g1-floor-e', 3220, 3600), step('g1-last-step', 3370, 100, 550),
  ],
  anchors: [anchor('g1-anchor-a', 738, 310), anchor('g1-bridge-rescue', 2500, 325), anchor('g1-anchor-b', 3060, 285)],
  conveyors: [belt('g1-training-belt', 1770, 2190, 75)], lifts: [], levers: [lever('g1-gate-lever', 1440)],
  doors: [gate('g1-gate', 1610, 620, 'g1-gate-lever')], fragiles: bridge('g1-fragile', 2350, 2650, 620, 1.25), steamJets: [],
  // The first ring spans an inspection trench with a real catch floor. A missed
  // swing teaches recovery; the later gap introduces the actual fall hazard.
  practiceGaps: [{ id: 'g1-training-gap', x: 740, w: 240, catchFloorId: 'g1-training-catch' }],
  hazards: [pit('g1-pit-b', 2900, 3220)],
  collectibles: [core('g1-core-a', 380, 475), core('g1-core-b', 738, 460), core('g1-core-c', 1280, 515), core('g1-core-d', 2020, 475), core('g1-core-e', 2500, 470), core('g1-core-f', 3060, 435)],
  checkpoints: [checkpoint('g1-check-a', 980), checkpoint('g1-check-b', 1700), checkpoint('g1-check-c', 2270), checkpoint('g1-check-d', 2780)],
  exit: { id: 'g1-exit', x: 3480, y: 545, w: 94, h: 150 },
  tutorials: [{ x: 170, y: 500, text: 'A · D 이동     SPACE 점프', kind: 'move' }, { x: 580, y: 445, text: '황동 고리를 잡고, 놓으면 날아갑니다', kind: 'grapple' }, { x: 1400, y: 475, text: '레버 가까이에서 F', kind: 'lever' }, { x: 2280, y: 475, text: '금이 간 발판은 잠시 뒤 무너집니다', kind: 'fragile' }],
  scenery: [{ kind: 'gear', x: 250, y: 390, r: 105 }, { kind: 'gear', x: 1500, y: 230, r: 145 }, { kind: 'pipe', x: 2080, y: 300, h: 330 }, { kind: 'gear', x: 3330, y: 255, r: 180 }],
});

Object.assign(LEVELS[1], {
  width: 4600, music: 'title', difficulty: '기초', parTime: 180, objective: '두 상자의 무게를 한 저울에 모으세요',
  description: '상자 하나로는 부족합니다. 필요한 무게를 읽고 두 상자를 모아 보세요.',
  hint: '상자 하나는 6, 저울의 목표는 10입니다. 두 상자를 함께 올린 뒤 위로 넘어가세요.',
  sections: [section('둘이 채우는 저울', 0, 1450, '상자 6 + 상자 6. 목표 10을 넘도록 두 상자를 넓은 판 위에 모으세요.'), section('위쪽 작업장', 1450, 3000, '역방향 벨트와 틈을 지나 승강기에 타세요. F로 올린 뒤 위층에 내립니다.'), section('부서진 회랑', 3000, 4600, '금이 간 다리는 멈추지 않고 건너세요. 마지막 틈에서 황동 고리를 잡습니다.')],
  solids: [
    ...bounds(4600), floor('g2-floor-a', 0, 1490), lintel('g2-door-lintel', 1040, 620, 760), lockedHead('g2-gate-head', 1085), floor('g2-floor-b', 1720, 1990), floor('g2-belt-under', 1990, 2410, 660),
    floor('g2-lift-approach', 2410, 2630), floor('g2-shaft-bottom', 2630, 2810, 720), floor('g2-upper-floor', 2810, 3200, 420), step('g2-upper-bonus', 3070, 100, 335, 420),
    floor('g2-stair-a', 3200, 3420, 500), floor('g2-stair-b', 3420, 3520, 580), floor('g2-bridge-approach', 3520, 3630), floor('g2-swing-approach', 3910, 4070), floor('g2-last-floor', 4350, 4600),
  ],
  props: [{ id: 'g2-weight', kind: 'crate', x: 690, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }, { id: 'g2-weight-b', kind: 'crate', x: 780, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }],
  plates: [{ id: 'g2-plate', x: 910, y: 625, w: 240, h: 10, minMass: 10, requiredCount: 2, doorId: 'g2-door' }],
  anchors: [anchor('g2-anchor-a', 1605, 300), anchor('g2-anchor-b', 4210, 295)],
  conveyors: [belt('g2-return-belt', 1990, 2410, -65)], lifts: [lift('g2-workshop-lift', 2720, 'g2-lift-lever', -200, 7)], levers: [{ ...lever('g2-lift-lever', 2650, 620, 125), parentLiftId: 'g2-workshop-lift', localOffset: { x: -70, y: -52 } }],
  fragiles: bridge('g2-fragile', 3630, 3910, 620, .95), steamJets: [], hazards: [pit('g2-pit-a', 1490, 1720), pit('g2-bridge-pit', 3630, 3910), pit('g2-pit-b', 4070, 4350)],
  collectibles: [core('g2-core-a', 874, 535), core('g2-core-b', 1605, 446), core('g2-core-c', 2180, 470), core('g2-core-d', 3070, 225), core('g2-core-e', 3770, 470), core('g2-core-f', 4210, 440)],
  checkpoints: [checkpoint('g2-check-a', 1270), checkpoint('g2-check-d', 2910, 420), checkpoint('g2-check-f', 3990)],
  exit: { id: 'g2-exit', x: 4490, y: 545, w: 94, h: 150 },
  tutorials: [{ x: 480, y: 450, text: '상자 6 + 상자 6 → 저울 목표 10', kind: 'weight' }, { x: 875, y: 340, text: '두 상자의 무게를 남기고 넘어가세요', kind: 'plate' }, { x: 2510, y: 460, text: '승강기에 올라 F · 위층에서 내리기', kind: 'lift' }],
  scenery: [{ kind: 'gear', x: 260, y: 240, r: 155 }, { kind: 'gear', x: 1110, y: 210, r: 115 }, { kind: 'pipe', x: 2460, y: 290, h: 330 }, { kind: 'gear', x: 3330, y: 210, r: 150 }, { kind: 'pipe', x: 4530, y: 315, h: 330 }],
});

Object.assign(LEVELS[2], {
  width: 4800, music: 'explore', difficulty: '응용', parTime: 190, objective: '연속 진자와 운반차를 타고 회랑을 건너세요',
  description: '발아래의 세계도 함께 움직입니다. 흔들리는 발판 너머 운반차가 기다립니다.',
  hint: '흔들리는 발판 위에 직접 착지하고 다음 가장자리로 뛰세요. 운반차에 올라 F를 누르면 출발합니다.',
  sections: [section('서로 다른 박자', 0, 1530, '첫 발판에 착지한 뒤 다음 도약을 준비하세요. 몸무게가 발판의 각도를 바꿉니다.'), section('회랑을 가로지르는 차', 1530, 3250, '세 번째 진자를 건너 운반차에 타세요. F로 출발한 뒤 반대편에 내립니다.'), section('마지막 흔들림', 3250, 4800, '바닥 없는 다리와 마지막 스윙을 이어갑니다. 다음 랜턴은 출구입니다.')],
  solids: [
    ...bounds(4800), floor('g3-floor-a', 0, 520), floor('g3-floor-b', 850, 1080, 600), floor('g3-floor-c', 1530, 1790, 600), floor('g3-ferry-approach', 2130, 2680),
    step('g3-approach-step', 2440, 100, 540), floor('g3-ferry-arrival', 3170, 3870), lintel('g3-gate-lintel', 3600), floor('g3-final-approach', 4170, 4370), floor('g3-last-floor', 4630, 4800),
  ],
  anchors: [anchor('g3-anchor-d', 4500, 290)],
  conveyors: [], lifts: [{ id: 'g3-ferry', x: 2770, y: 632, w: 180, h: 24, axis: 'x', travel: 310, period: 6.2, phase: 0, leverId: 'g3-ferry-lever' }],
  levers: [{ ...lever('g3-ferry-lever', 2700, 620, 155), parentLiftId: 'g3-ferry', localOffset: { x: -70, y: -52 } }, lever('g3-gate-lever', 3440)], doors: [gate('g3-gate', 3600, 620, 'g3-gate-lever')],
  fragiles: bridge('g3-fragile', 3870, 4170, 620, .8), steamJets: [],
  hazards: [pit('g3-pit-a', 520, 850), pit('g3-pit-b', 1080, 1530), pit('g3-pit-c', 1790, 2130), pit('g3-ferry-pit', 2680, 3170), pit('g3-bridge-pit', 3870, 4170), pit('g3-pit-d', 4370, 4630)],
  collectibles: [core('g3-core-a', 690, 477), core('g3-core-b', 1330, 470), core('g3-core-c', 1975, 443), core('g3-core-d', 2970, 470), core('g3-core-e', 3750, 480), core('g3-core-f', 4500, 430)],
  checkpoints: [checkpoint('g3-check-b', 1660, 600), checkpoint('g3-check-d', 3240)],
  exit: { id: 'g3-exit', x: 4710, y: 545, w: 94, h: 150 },
  tutorials: [{ x: 420, y: 470, text: '기울어지는 발판, 움직이는 무게', kind: 'balance' }, { x: 2500, y: 465, text: '차에 올라 F · 반대편에서 내리세요', kind: 'ferry' }],
  scenery: [{ kind: 'gear', x: 310, y: 280, r: 165 }, { kind: 'gear', x: 1730, y: 205, r: 145 }, { kind: 'pipe', x: 2600, y: 280, h: 330 }, { kind: 'gear', x: 3590, y: 225, r: 135 }, { kind: 'pipe', x: 4730, y: 305, h: 330 }],
});

Object.assign(LEVELS[3], {
  width: 5600, music: 'tension', difficulty: '최종', parTime: 240, objective: '두 저울과 마지막 동력을 함께 연결하세요',
  description: '동력을 올리고, 무게를 나누고, 연속된 틈을 건너세요. 지나온 기술이 한 길로 이어집니다.',
  hint: '승강기로 동력을 올린 뒤 상자를 서로 다른 두 저울에 하나씩 놓으세요. 양쪽 저울이 동시에 눌려야 문이 열립니다.',
  sections: [section('도시 위의 도약', 0, 1970, '두 틈을 이어서 넘으세요. 중간 발판에서 속도와 줄 길이를 다시 잡습니다.'), section('나누어 놓는 무게', 1970, 3740, '승강기 동력을 켜고, 두 상자를 각각 다른 저울에 놓으세요. 첫 상자를 남겨 두고 두 번째로 넘어가세요.'), section('심장이 뛰는 순간', 3740, 5600, '낡은 다리와 두 번의 긴 도약을 이어갑니다. 다음 바닥에 닿기 전 고리를 너무 빨리 놓지 마세요.')],
  solids: [
    ...bounds(5600), floor('g4-floor-a', 0, 580), floor('g4-floor-b', 930, 1610), step('g4-middle-step', 1260, 120, 530), floor('g4-arrival', 1970, 2090),
    floor('g4-belt-under', 2090, 2490, 660), floor('g4-lift-bottom', 2490, 2670, 720), floor('g4-upper-floor', 2670, 3240, 390), lockedHead('g4-gate-head', 3150, 390),
    floor('g4-stair-a', 3240, 3390, 470), floor('g4-stair-b', 3390, 3550, 550), floor('g4-bridge-approach', 3550, 3740), floor('g4-first-launch', 4080, 4350),
    floor('g4-middle-landing', 4710, 4930), floor('g4-last-floor', 5290, 5600), step('g4-heart-step-a', 5370, 100, 560), step('g4-heart-step-b', 5520, 160, 480),
  ],
  props: [{ id: 'g4-weight-a', kind: 'crate', x: 2730, y: 356, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }, { id: 'g4-weight-b', kind: 'crate', x: 2930, y: 356, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }],
  anchors: [anchor('g4-anchor-a', 750, 260), anchor('g4-anchor-b', 1790, 220), anchor('g4-anchor-c', 4530, 220), anchor('g4-anchor-d', 5110, 220)],
  conveyors: [belt('g4-heart-belt', 2090, 2490, 100)], lifts: [lift('g4-heart-lift', 2580, 'g4-lift-lever', -230, 7.2)],
  levers: [{ ...lever('g4-lift-lever', 2510, 620, 125), label: '승강기 · 관문 동력', parentLiftId: 'g4-heart-lift', localOffset: { x: -70, y: -52 } }],
  plates: [{ id: 'g4-plate-a', x: 2820, y: 395, w: 140, h: 10, minMass: 4, requiredCount: 1 }, { id: 'g4-plate-b', x: 3020, y: 395, w: 140, h: 10, minMass: 4, requiredCount: 1 }],
  doors: [{ ...gate('g4-upper-gate', 3150, 390, 'g4-lift-lever'), plateIds: ['g4-plate-a', 'g4-plate-b'], requireAll: true, conditionMode: 'all' }],
  puzzleClues: [{ id: 'g4-balance-clue', kind: 'weight', x: 2810, y: 225, plateIds: ['g4-plate-a', 'g4-plate-b'], requiredCount: 2, text: '두 저울에 하나씩' }],
  fragiles: bridge('g4-fragile', 3740, 4080, 620, .6),
  steamJets: [
    { id: 'g4-upper-steam', x: 3340, y: 410, w: 140, h: 120, period: 4.8, onFor: 1.3, phase: .2, direction: 'right', strength: 1400 },
    { id: 'g4-bridge-steam', x: 3910, y: 565, w: 130, h: 110, period: 4.8, onFor: 1.1, phase: .55, direction: 'right', strength: 1100 },
  ],
  hazards: [pit('g4-pit-a', 580, 930), pit('g4-pit-b', 1610, 1970), pit('g4-bridge-pit', 3740, 4080), pit('g4-pit-c', 4350, 4710), pit('g4-pit-d', 4930, 5290)],
  collectibles: [core('g4-core-a', 750, 430), core('g4-core-b', 1790, 420), core('g4-core-c', 2780, 300), core('g4-core-d', 3910, 450), core('g4-core-e', 4530, 410), core('g4-core-f', 5110, 410)],
  checkpoints: [checkpoint('g4-check-b', 2040), checkpoint('g4-check-e', 4160)],
  exit: { id: 'g4-exit', x: 5510, y: 420, w: 100, h: 130 },
  tutorials: [{ x: 450, y: 466, text: '두 번의 도약을 하나로 이어갑니다', kind: 'final-swing' }, { x: 2390, y: 465, text: '승강기를 켜고, 두 저울에 하나씩', kind: 'lift' }, { x: 4220, y: 465, text: '다음 두 틈 사이에는 랜턴이 없습니다', kind: 'final' }],
  scenery: [{ kind: 'gear', x: 210, y: 240, r: 190 }, { kind: 'gear', x: 1430, y: 220, r: 180 }, { kind: 'pipe', x: 2380, y: 280, h: 340 }, { kind: 'gear', x: 3560, y: 210, r: 165 }, { kind: 'gear', x: 4780, y: 180, r: 155 }, { kind: 'heart', x: 5510, y: 325, r: 90 }],
});

const freight = {
  id: 'freight', name: '운송로', subtitle: 'THE FREIGHT LINE',
  description: '먼지 쌓인 화물과 긴 벨트. 오래 멈춰 있던 운송로를 다시 이어 주세요.',
  hint: '벨트는 당신과 화물을 함께 운반합니다. 승강기에 올라 레버를 켜고 위층 관문을 통과하세요.',
  objective: '운송 방향을 바꾸고 화물을 저울로 보내세요', theme: 'freight', accent: '#d3a179', music: 'explore', difficulty: '숙련',
  width: 5000, height: 900, spawn: { x: 130, y: 564 }, parTime: 190,
  sections: [section('화물의 목적지', 0, 1730, '방향 레버로 화살표를 오른쪽으로 돌리세요. 화물이 저울 위에 남아야 관문이 열립니다.'), section('상층 하역장', 1730, 3350, '승강기 위에서 F. 위층 레버를 켠 뒤 하역장 아래로 내려갑니다.'), section('역방향 운송로', 3350, 5000, '역방향 벨트와 바닥 없는 다리를 이어서 통과하세요. 마지막 고리는 탈출용입니다.')],
  solids: [
    ...bounds(5000), floor('fr-start', 0, 500), floor('fr-belt-under-a', 500, 1060, 660), floor('fr-launch', 1060, 1490), lockedHead('fr-delivery-gate-head', 1330), floor('fr-lift-approach', 1730, 2290),
    floor('fr-lift-bottom', 2290, 2470, 720), floor('fr-upper-floor', 2470, 2990, 390), lintel('fr-upper-lintel', 2910, 390), floor('fr-stair-a', 2990, 3170, 470),
    floor('fr-stair-b', 3170, 3330, 550), floor('fr-belt-approach', 3330, 3450), floor('fr-belt-under-b', 3450, 4010, 660), floor('fr-bridge-approach', 4010, 4160),
    floor('fr-last-launch', 4460, 4620), floor('fr-last-floor', 4870, 5000),
  ],
  props: [{ id: 'fr-cargo-a', kind: 'crate', x: 850, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }],
  anchors: [anchor('fr-anchor-a', 1610, 290), anchor('fr-anchor-b', 4745, 290)],
  conveyors: [{ ...belt('fr-outbound-belt', 500, 1060, 130), leverId: 'fr-direction-lever', offSpeed: -110 }, belt('fr-return-belt', 3450, 4010, -85)], lifts: [lift('fr-cargo-lift', 2380, 'fr-lift-lever', -230, 7.2)],
  levers: [{ ...lever('fr-direction-lever', 400), label: '화물 운송 방향', glyph: '↔' }, lever('fr-lift-lever', 2310, 620, 125), lever('fr-gate-lever', 2760, 390)],
  doors: [{ id: 'fr-delivery-gate', x: 1330, y: 518, w: 48, h: 204, plateId: 'fr-delivery-plate', leverId: 'fr-direction-lever', conditionMode: 'all' }, gate('fr-upper-gate', 2910, 390, 'fr-gate-lever')],
  plates: [{ id: 'fr-delivery-plate', x: 1245, y: 625, w: 430, h: 10, minMass: 4, requiredCount: 1, doorId: 'fr-delivery-gate' }],
  puzzleClues: [{ id: 'fr-direction-clue', kind: 'direction', x: 400, y: 465, leverId: 'fr-direction-lever', text: '화물을 오른쪽 저울로' }],
  fragiles: bridge('fr-fragile', 4160, 4460, 620, .7), steamJets: [], hazards: [pit('fr-pit-a', 1490, 1730), pit('fr-bridge-pit', 4160, 4460), pit('fr-pit-b', 4620, 4870)],
  collectibles: [core('fr-core-a', 820, 465), core('fr-core-b', 1570, 440), core('fr-core-c', 2560, 300), core('fr-core-d', 2820, 290), core('fr-core-e', 3970, 480), core('fr-core-f', 4745, 430)],
  checkpoints: [checkpoint('fr-check-b', 1810), checkpoint('fr-check-e', 3370)],
  exit: { id: 'fr-exit', x: 4930, y: 545, w: 90, h: 150 },
  tutorials: [{ x: 650, y: 460, text: '방향을 바꿔 화물을 저울로 보내세요', kind: 'conveyor' }, { x: 2180, y: 455, text: '화물 승강기 · 올라탄 다음 F', kind: 'lift' }, { x: 3370, y: 475, text: '이번 벨트와 다리는 한 번에 건넙니다', kind: 'conveyor' }],
  scenery: [{ kind: 'gear', x: 320, y: 250, r: 160 }, { kind: 'pipe', x: 1180, y: 290, h: 330 }, { kind: 'gear', x: 2260, y: 215, r: 145 }, { kind: 'pipe', x: 3420, y: 290, h: 330 }, { kind: 'gear', x: 4570, y: 220, r: 150 }],
};

const boiler = {
  id: 'boiler', name: '증기기관실', subtitle: 'THE BOILER ROOM',
  description: '꺼졌다 켜지는 증기 사이로, 도시의 온기가 조금씩 돌아옵니다.',
  hint: '증기는 몸을 밀어 올리거나 옆으로 보냅니다. 잠잠해지는 때를 기다려도, 힘을 빌려 건너도 됩니다.',
  objective: '명판의 순서대로 밸브를 열고 증기 길을 건너세요', theme: 'boiler', accent: '#9ac3c0', music: 'tension', difficulty: '도전',
  width: 5200, height: 900, spawn: { x: 130, y: 564 }, parTime: 200,
  sections: [section('첫 번째 숨', 0, 1590, '증기는 몸을 밀어냅니다. 힘을 빌려 뛰거나 잠잠해지는 때를 기다리세요.'), section('밸브의 순서', 1590, 3640, '황동 명판의 II → I → III 순서대로 밸브 가까이에서 F. 틀리면 처음부터 다시 맞춥니다.'), section('위로 돌아오는 온기', 3640, 5200, '승강기와 역풍을 함께 넘으세요. 다음 랜턴까지는 위층 통로를 완주해야 합니다.')],
  solids: [
    ...bounds(5200), floor('bo-start', 0, 1250), step('bo-first-step', 1120, 100, 540), floor('bo-bridge-approach', 1590, 1960), floor('bo-gate-floor', 2320, 3010),
    lockedHead('bo-gate-head', 2870), floor('bo-belt-under', 3010, 3420, 660), floor('bo-lift-approach', 3420, 3640), floor('bo-lift-bottom', 3640, 3820, 720),
    floor('bo-upper-floor', 3820, 4160, 400), floor('bo-stair-a', 4160, 4330, 480), floor('bo-stair-b', 4330, 4500, 560), floor('bo-final-launch', 4500, 4630), floor('bo-last-floor', 4940, 5200),
  ],
  props: [], anchors: [anchor('bo-anchor-a', 1420, 280), anchor('bo-anchor-b', 4785, 280)],
  conveyors: [belt('bo-cooling-belt', 3010, 3420, -70)], lifts: [lift('bo-pressure-lift', 3730, 'bo-lift-lever', -220, 6.8)],
  levers: [{ ...lever('bo-valve-i', 2380), kind: 'valve', glyph: 'I', label: '밸브 I' }, { ...lever('bo-valve-ii', 2540), kind: 'valve', glyph: 'II', label: '밸브 II' }, { ...lever('bo-valve-iii', 2700), kind: 'valve', glyph: 'III', label: '밸브 III' }, { ...lever('bo-lift-lever', 3660, 620, 125), parentLiftId: 'bo-pressure-lift', localOffset: { x: -70, y: -52 } }],
  sequenceLocks: [{ id: 'bo-valve-lock', levers: ['bo-valve-ii', 'bo-valve-i', 'bo-valve-iii'], doorId: 'bo-gate' }],
  doors: [{ id: 'bo-gate', x: 2870, y: 518, w: 48, h: 204, sequenceLockId: 'bo-valve-lock' }], plates: [],
  puzzleClues: [{ id: 'bo-valve-clue', kind: 'sequence', x: 2510, y: 400, sequenceId: 'bo-valve-lock' }],
  fragiles: bridge('bo-fragile', 1960, 2320, 620, .7),
  steamJets: [
    { id: 'bo-training-steam', x: 540, y: 550, w: 95, h: 140, period: 4.8, onFor: 1.45, phase: 0, direction: 'up', strength: 2800 },
    { id: 'bo-cross-steam', x: 940, y: 550, w: 260, h: 140, period: 4.2, onFor: 1.2, phase: .35, direction: 'right', strength: 1400 },
    { id: 'bo-launch-steam', x: 1420, y: 690, w: 120, h: 180, period: 4.8, onFor: 1.4, phase: .2, direction: 'up', strength: 2800 },
    { id: 'bo-bridge-steam', x: 2140, y: 560, w: 130, h: 120, period: 4.8, onFor: 1.2, phase: .45, direction: 'right', strength: 1200 },
    { id: 'bo-upper-steam', x: 4020, y: 340, w: 210, h: 120, period: 4.8, onFor: 1.3, phase: .6, direction: 'left', strength: 1200 },
    { id: 'bo-final-steam', x: 4785, y: 690, w: 130, h: 180, period: 5.2, onFor: 1.4, phase: .4, direction: 'up', strength: 2800 },
  ],
  hazards: [pit('bo-pit-a', 1250, 1590), pit('bo-bridge-pit', 1960, 2320), pit('bo-pit-b', 4630, 4940)],
  collectibles: [core('bo-core-a', 540, 400), core('bo-core-b', 1420, 430), core('bo-core-c', 2140, 450), core('bo-core-d', 3140, 475), core('bo-core-e', 4050, 300), core('bo-core-f', 4785, 410)],
  checkpoints: [checkpoint('bo-check-b', 1700), checkpoint('bo-check-e', 3340), checkpoint('bo-check-g', 4560)],
  exit: { id: 'bo-exit', x: 5080, y: 545, w: 94, h: 150 },
  tutorials: [{ x: 370, y: 460, text: '증기의 힘을 빌리거나, 잠시 기다리세요', kind: 'steam' }, { x: 1810, y: 470, text: '다리 위에서는 멈추지 마세요', kind: 'fragile' }, { x: 3520, y: 465, text: '승강기에 올라 F', kind: 'lift' }],
  scenery: [{ kind: 'pipe', x: 420, y: 280, h: 350 }, { kind: 'gear', x: 1170, y: 225, r: 155 }, { kind: 'pipe', x: 2440, y: 280, h: 350 }, { kind: 'gear', x: 3510, y: 215, r: 160 }, { kind: 'pipe', x: 5000, y: 280, h: 350 }],
};

LEVELS.splice(3, 0, freight, boiler);

// The final chamber has no collectible gate: its exit responds to the defeated
// outer machine and inner controller. Side aprons leave room to read an attack.
LEVELS.push({
  id: 'engine', name: '시계탑의 심장', subtitle: 'THE CLOCKWORK ENGINE',
  description: '중앙기관의 외피를 부수면 도시의 통제핵 초침이 깨어납니다.',
  hint: '낙하선과 충격파를 피하고, 공격 뒤 열린 코어를 렌치나 갈고리로 공략하세요.',
  objective: '중앙기관의 외피를 벗기고 내부 초침을 멈추세요',
  theme: 'engine', accent: '#e0aa75', music: 'boss', difficulty: '보스',
  width: 1800, height: 900, spawn: { x: 150, y: 564 }, parTime: 240,
  sections: [
    section('마지막 문턱', 0, 400, '낙하선에서 벗어나고 충격파를 뛰어넘으세요. 열린 코어가 반격 기회입니다.'),
    section('시간을 삼킨 기관', 400, 1400, '공격 뒤 내려온 코어를 렌치로 치세요. 톱니탄은 닿기 직전에 반사하세요.'),
    section('다시 흐르는 시간', 1400, 1800, '기관의 심장을 멈추면 오른쪽 출구가 열립니다.'),
  ],
  solids: [...bounds(1800), floor('engine-floor', 0, 1800)],
  props: [],
  anchors: [],
  conveyors: [], lifts: [], levers: [], doors: [], plates: [], fragiles: [], steamJets: [], hazards: [], collectibles: [],
  checkpoints: [checkpoint('engine-entry', 260)],
  exit: { id: 'engine-exit', x: 1690, y: 545, w: 94, h: 150 },
  boss: {
    id: 'clockwork-engine', x: 900, y: 350, w: 560, h: 540,
    core: { id: 'engine-core', x: 900, y: 350, r: 44 },
    shellMaxHp: 6, heartMaxHp: 8,
    arena: { left: 400, right: 1400, floorY: 620 },
    bpm: 95.45, offset: .6086, musicDuration: 179.6,
  },
  tutorials: [
    { x: 240, y: 465, text: '낙하선 회피 · 충격파는 점프', kind: 'boss-warning' },
    { x: 900, y: 190, text: '기관이 멈추면 열린 코어에 반격', kind: 'boss-core' },
  ],
  scenery: [{ kind: 'pipe', x: 330, y: 290, h: 340 }, { kind: 'pipe', x: 1470, y: 290, h: 340 }],
});

const foundry = {
  id: 'foundry', name: '주조소', subtitle: 'THE FOUNDRY', difficulty: '심화',
  description: '상층의 저울까지 주물을 보내야 길이 열립니다. 이번에는 몸과 화물이 함께 올라갑니다.',
  hint: '화물을 승강기에 싣고 F로 올리세요. 위층에서는 상자를 밀어 저울 위에 남겨 둡니다.',
  objective: '주물을 승강기로 올려 상층 관문을 여세요', theme: 'foundry', accent: '#c9966f', music: 'explore',
  width: 5000, height: 900, spawn: { x: 130, y: 564 }, parTime: 250,
  sections: [section('높이를 바꾸는 화물', 0, 1800, '벨트가 주물을 승강기로 보냅니다. 화물을 오른쪽에 싣고 함께 올라 상층 저울로 미세요.'), section('주조로의 숨', 1800, 3480, '증기가 잠잠해질 때 다리로 들어가세요. 다리를 건넌 뒤 짧은 도약으로 고리에 접근합니다.'), section('상층 냉각로', 3480, 5000, '두 번째 승강기 위에는 역방향 냉각 벨트가 있습니다. 내려가는 계단까지 계속 이동하세요.')],
  solids: [...bounds(5000), floor('fo-start', 0, 500), floor('fo-loading-under', 500, 900, 660), floor('fo-shaft-bottom', 900, 1080, 720), floor('fo-upper-workshop', 1080, 1700, 390), lockedHead('fo-cargo-gate-head', 1560, 390), floor('fo-stair-a', 1700, 1900, 470), floor('fo-stair-b', 1900, 2100, 550), floor('fo-hot-approach', 2100, 2400), floor('fo-hot-landing', 2800, 3120), floor('fo-lift-approach', 3460, 3900), floor('fo-last-shaft', 3900, 4080, 720), floor('fo-cooling-under', 4080, 4460, 460), floor('fo-last-stair', 4460, 4700, 500), floor('fo-exit-floor', 4700, 5000, 580)],
  props: [{ id: 'fo-casting', kind: 'crate', x: 650, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }],
  conveyors: [belt('fo-loading-belt', 500, 900, 85), belt('fo-cooling-belt', 4080, 4460, -85, 420)],
  lifts: [{ ...lift('fo-cargo-lift', 990, 'fo-cargo-lever', -230, 8.5), endpointPause: 1.5 }, { ...lift('fo-cooling-lift', 3990, 'fo-cooling-lever', -200, 7), endpointPause: .8 }],
  levers: [{ ...lever('fo-cargo-lever', 1025, 620, 120), label: '주물 승강기', parentLiftId: 'fo-cargo-lift', localOffset: { x: 35, y: -52 } }, { ...lever('fo-cooling-lever', 3920, 620, 125), label: '냉각로 승강기', parentLiftId: 'fo-cooling-lift', localOffset: { x: -70, y: -52 } }],
  plates: [{ id: 'fo-cargo-plate', x: 1370, y: 395, w: 220, h: 10, minMass: 4, requiredCount: 1, doorId: 'fo-cargo-gate' }],
  doors: [{ id: 'fo-cargo-gate', x: 1560, y: 288, w: 48, h: 204, plateId: 'fo-cargo-plate' }],
  anchors: [anchor('fo-cross-anchor', 3290, 300)],
  fragiles: bridge('fo-hot-bridge', 2400, 2800, 620, .65),
  steamJets: [{ id: 'fo-hot-wind', x: 2520, y: 555, w: 220, h: 130, period: 4.6, onFor: 1.4, phase: .2, direction: 'left', strength: 1700 }, { id: 'fo-rising-heat', x: 2690, y: 565, w: 120, h: 110, period: 4.6, onFor: 1.3, phase: .55, direction: 'up', strength: 2600 }, { id: 'fo-cooling-wind', x: 4280, y: 355, w: 160, h: 130, period: 4.8, onFor: 1.4, phase: .3, direction: 'left', strength: 1200 }],
  hazards: [pit('fo-bridge-pit', 2400, 2800), pit('fo-cross-pit', 3120, 3460)],
  collectibles: [core('fo-core-a', 650, 480), core('fo-core-b', 1300, 300), core('fo-core-c', 2580, 450), core('fo-core-d', 3290, 435), core('fo-core-e', 4300, 315), core('fo-core-f', 4820, 490)],
  checkpoints: [checkpoint('fo-check-a', 1810, 470), checkpoint('fo-check-b', 3560)],
  puzzleClues: [{ id: 'fo-loading-clue', kind: 'weight', x: 760, y: 430, plateId: 'fo-cargo-plate', requiredCount: 1, text: '주물을 상층 저울로' }],
  exit: { id: 'fo-exit', x: 4880, y: 505, w: 94, h: 150 },
  tutorials: [{ x: 840, y: 465, text: '주물을 싣고 함께 올라가세요', kind: 'cargo' }, { x: 2260, y: 465, text: '증기가 멎을 때 진입 · 다리 위에서 멈추지 않기', kind: 'steam' }],
  scenery: [{ kind: 'gear', x: 310, y: 240, r: 175 }, { kind: 'pipe', x: 1780, y: 250, h: 350 }, { kind: 'pipe', x: 2390, y: 270, h: 360 }, { kind: 'gear', x: 3520, y: 235, r: 155 }, { kind: 'pipe', x: 4690, y: 265, h: 330 }],
};

const observatory = {
  id: 'observatory', name: '관측실', subtitle: 'THE OBSERVATORY', difficulty: '정밀',
  description: '별을 읽던 기계는 균형으로 잠겨 있습니다. 추를 남겨 두고, 다른 화물을 반대편으로 보내세요.',
  hint: '시소 위 추를 왼쪽으로 옮기면 접점이 눌립니다. 다음 문에는 운반차의 화물을 실어 보내야 합니다.',
  objective: '균형 접점과 화물 저울을 차례로 연결하세요', theme: 'observatory', accent: '#afc8d5', music: 'tension',
  width: 5400, height: 900, spawn: { x: 130, y: 564 }, parTime: 270,
  sections: [section('추가 남기는 균형', 0, 1730, '시소 위 추를 왼쪽에 남겨 두세요. 판 끝이 접점을 누른 상태로 오른쪽 문을 통과합니다.'), section('건너편의 저울', 1730, 3280, '화물과 함께 운반차에 타세요. 도착하면 화물을 벨트로 끌어내려 두 번째 관문을 엽니다.'), section('도시 위의 귀환', 3280, 5400, '낡은 다리와 두 긴 틈을 이어갑니다. 짧은 로프를 걸려면 먼저 점프해 고리에 접근하세요.')],
  solids: [...bounds(5400), floor('ob-start', 0, 660), floor('ob-counterweight-stop', 1010, 1080), floor('ob-first-arrival', 1080, 1900), lockedHead('ob-balance-gate-head', 1520), floor('ob-delivery-under', 2520, 2860, 660), floor('ob-delivery-floor', 2860, 3520), lockedHead('ob-cargo-gate-head', 3190), floor('ob-bridge-arrival', 3860, 4140), floor('ob-middle-landing', 4520, 4750), floor('ob-exit-floor', 5100, 5400)],
  props: [{ id: 'ob-balance-beam', kind: 'plank', x: 870, y: 570, w: 420, h: 24, mass: 8, magnetic: false, friction: .65, frictionStatic: 1, angularSpring: 4, angularDamping: 60, pivot: { x: 870, y: 570 } }, { id: 'ob-balance-weight', kind: 'crate', x: 870, y: 522, w: 64, h: 68, mass: 6, magnetic: true, friction: .45, frictionStatic: .8, label: '6' }, { id: 'ob-ferry-cargo', kind: 'crate', x: 2045, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' }],
  plates: [{ id: 'ob-balance-pad', x: 710, y: 625, w: 100, h: 10, minMass: 4, balanceBeamId: 'ob-balance-beam', label: '균형 접점', doorId: 'ob-balance-gate' }, { id: 'ob-cargo-plate', x: 2960, y: 625, w: 200, h: 10, minMass: 4, requiredCount: 1, doorId: 'ob-cargo-gate' }],
  doors: [{ id: 'ob-balance-gate', x: 1520, y: 518, w: 48, h: 204, plateId: 'ob-balance-pad' }, { id: 'ob-cargo-gate', x: 3190, y: 518, w: 48, h: 204, plateId: 'ob-cargo-plate' }],
  conveyors: [belt('ob-unloading-belt', 2522, 2860, 130)],
  lifts: [{ id: 'ob-cargo-ferry', x: 2010, y: 632, w: 220, h: 24, axis: 'x', travel: 400, period: 6.4, phase: 0, leverId: 'ob-ferry-lever', endpointPause: 2, magnetic: false }],
  levers: [{ ...lever('ob-ferry-lever', 1940, 620, 180), label: '화물 운반차', parentLiftId: 'ob-cargo-ferry', localOffset: { x: -70, y: -52 } }],
  anchors: [anchor('ob-anchor-a', 4330, 300), anchor('ob-anchor-b', 4925, 290)],
  fragiles: bridge('ob-final-bridge', 3520, 3860, 620, .6),
  steamJets: [{ id: 'ob-high-wind', x: 4010, y: 550, w: 170, h: 140, period: 4.4, onFor: 1.2, phase: .4, direction: 'left', strength: 1350 }],
  hazards: [pit('ob-balance-pit', 660, 1080), pit('ob-ferry-pit', 1900, 2520), pit('ob-bridge-pit', 3520, 3860), pit('ob-pit-a', 4140, 4520), pit('ob-pit-b', 4750, 5100)],
  collectibles: [core('ob-core-a', 870, 420), core('ob-core-b', 1390, 490), core('ob-core-c', 2410, 450), core('ob-core-d', 3280, 510), core('ob-core-e', 4330, 435), core('ob-core-f', 4925, 425)],
  checkpoints: [checkpoint('ob-check-a', 1670), checkpoint('ob-check-b', 3330)],
  puzzleClues: [{ id: 'ob-balance-clue', kind: 'weight', x: 870, y: 385, plateId: 'ob-balance-pad', requiredCount: 1, text: '추를 왼쪽에 남겨 균형 고정' }, { id: 'ob-cargo-clue', kind: 'direction', x: 1830, y: 460, text: '화물도 함께 건너갑니다' }],
  exit: { id: 'ob-exit', x: 5290, y: 545, w: 94, h: 150 },
  tutorials: [{ x: 510, y: 465, text: '추의 반대편으로 넘어가 왼쪽으로 미세요', kind: 'balance' }, { x: 2670, y: 465, text: '화물을 벨트 위로 끌어내리세요', kind: 'cargo' }],
  scenery: [{ kind: 'gear', x: 330, y: 220, r: 180 }, { kind: 'gear', x: 1590, y: 230, r: 160 }, { kind: 'pipe', x: 2720, y: 250, h: 350 }, { kind: 'gear', x: 4010, y: 190, r: 175 }, { kind: 'gear', x: 5220, y: 220, r: 185 }],
};

LEVELS.splice(4, 0, foundry);
LEVELS.splice(6, 0, observatory);
for (const level of LEVELS) {
  for (const platform of level.lifts) platform.magnetic = false;
  for (const prop of level.props) {
    if (prop.kind === 'plank' || prop.kind === 'pendulum') prop.magnetic = false;
    if (level.id === 'pendulums' && prop.kind === 'plank') Object.assign(prop, { angularSpring: 1.6, angularDamping: 35 });
  }
}

// Each defence machine guards an existing decision, rather than adding an
// empty corridor. Ground height is explicit so the telegraph and contact body
// agree even on the upper workshop floors.
const defender = (id, kind, x, floorY = 620, extra = {}) => {
  const h = { walker: 42, drone: 38, turret: 58, warden: 84, observer: 76 }[kind];
  const top = {
    walker: { topArmor: 'soft', stompable: true, stompBehavior: 'kill' },
    drone: { topArmor: 'blade', stompable: false, stompBehavior: 'armored' },
    turret: { topArmor: 'spikes', stompable: false, stompBehavior: 'armored' },
    warden: { topArmor: 'shell', stompable: true, stompBehavior: 'stun' },
    observer: { topArmor: 'blade', stompable: false, stompBehavior: 'armored' },
  }[kind];
  return { id, kind, x, y: floorY - (kind === 'drone' || kind === 'observer' ? 125 : h / 2), floorY, ...top, ...extra };
};
const room = id => LEVELS.find(level => level.id === id);
const plaque = (id, x, y, text, kind = 'combat') => ({ id, kind, x, y, text });

Object.assign(room('gatehouse'), {
  parTime: 155,
  description: '대정지 이후, 시계탑의 보호명령은 도시의 모든 움직임을 금지했습니다. 수리공은 그 명령을 거슬러 첫 문을 엽니다.',
  hint: 'A·D 이동, Space 점프, J·Z 렌치. 반사는 탄이 닿기 직전에 버튼을 다시 누르세요.',
  enemies: [
    defender('g1-watchman', 'walker', 500, 620, { hp: 1, left: 465, right: 550, range: 150, activationX: 430 }),
    defender('g1-training-turret', 'turret', 1280, 620, { activationX: 1080, projectileSpeed: 225 }),
  ],
});
room('gatehouse').sections[0].hint = '왼쪽 클릭으로 가까운 방어기계를 해제하세요. 예고 뒤 돌진은 점프로 넘을 수 있습니다.';
room('gatehouse').sections[1].hint = '주황 탄이 가까워질 때 클릭으로 되받아치세요. 레버는 가까이에서 F입니다.';
room('gatehouse').tutorials.unshift({ x: 240, y: 448, text: 'J · Z 렌치     SHIFT · K 회피', kind: 'combat' });
room('gatehouse').puzzleClues = [plaque('g1-protection-order', 180, 365, '보호명령: 모든 움직임을 금지한다.', 'story'), plaque('g1-reflect-clue', 1110, 430, '탄이 닿기 직전, 클릭')];

Object.assign(room('counterweight'), {
  parTime: 225,
  description: '방어기계가 두 번째 무게추를 붙들고 있습니다. 기계를 해제해 추를 되찾고, 두 상자의 실제 무게로 길을 여세요.',
  hint: '경비기계를 해제하면 질량6의 추가 떨어집니다. 기존 상자와 함께 목표10 저울에 모으세요.',
  enemies: [
    defender('g2-weight-keeper', 'walker', 570, 620, { hp: 1, groupId: 'g2-weight-release', left: 550, right: 620, activationX: 360, dropCargo: { id: 'g2-weight-b', w: 64, h: 68, mass: 6, label: '6' } }),
    defender('g2-return-turret', 'turret', 2520, 620, { activationX: 2260 }),
    defender('g2-stair-walker', 'walker', 3330, 500, { left: 3260, right: 3370, activationX: 3200 }),
  ],
});
room('counterweight').props = room('counterweight').props.filter(prop => prop.id !== 'g2-weight-b');
room('counterweight').sections[0].hint = '경비기계를 해제하면 추가 떨어집니다. 두 질량6 상자를 저울에 모아 목표10을 넘기세요.';
room('counterweight').tutorials[0].text = '기계를 해제해 추를 되찾기 · 6 + 6 → 10';
room('counterweight').puzzleClues = [{ ...plaque('g2-cargo-release-clue', 500, 425, '해제하면 추를 놓습니다. 무게는 직접 옮기세요.'), groupId: 'g2-weight-release', glyph: 'power' }];

Object.assign(room('pendulums'), {
  parTime: 235,
  enemies: [
    defender('g3-first-drone', 'drone', 330, 620, { left: 220, right: 430, activationX: 190 }),
    defender('g3-ferry-drone', 'drone', 2280, 620, { left: 2190, right: 2370, activationX: 2160 }),
    defender('g3-bridge-turret', 'turret', 3730, 620, { activationX: 3630 }),
  ],
});
room('pendulums').puzzleClues = [plaque('g3-dive-clue', 260, 400, '조준선에서 비키고, 내려온 드론을 타격하세요.')];

Object.assign(room('freight'), {
  parTime: 275,
  description: '운송반장은 모든 화물의 이동을 봉쇄했습니다. 돌진의 빈틈이나 화물의 무게를 이용해 승강기 동력을 되찾으세요.',
  hint: '방향 레버로 화물을 보내고 운송반장을 해제하세요. 동력이 돌아온 승강기는 올라타면 자동으로 출발합니다.',
  enemies: [
    defender('fr-entry-walker', 'walker', 275, 620, { left: 230, right: 360, activationX: 180 }),
    defender('fr-warden', 'warden', 2110, 620, { groupId: 'fr-control-network', left: 1920, right: 2225, activationX: 1870, label: '운송반장' }),
    defender('fr-belt-turret', 'turret', 3770, 620, { activationX: 3490 }),
  ],
});
room('freight').props.push({ id: 'fr-ram-cargo', kind: 'crate', x: 1980, y: 586, w: 64, h: 68, mass: 6, magnetic: true, label: '6' });
room('freight').lifts[0].combatGroupId = 'fr-control-network';
delete room('freight').lifts[0].leverId;
room('freight').lifts[0].waitForPassenger = true;
room('freight').lifts[0].endpointPause = .9;
room('freight').levers = room('freight').levers.filter(item => item.id !== 'fr-lift-lever');
Object.assign(room('freight').doors.find(door => door.id === 'fr-upper-gate'), { enemyGroupId: 'fr-control-network', conditionMode: 'all' });
room('freight').sections[1].hint = '화물로 돌진을 막거나 탄을 되돌리면 장갑이 열립니다. 낮은 충격파는 점프로 넘으세요. 해제 뒤 승강기에 타면 출발합니다.';
room('freight').tutorials.find(item => item.kind === 'lift').text = '운송반장 해제 → 자동 승강기';
room('freight').powerLinks = [{ id: 'fr-motor-circuit', fromEnemyId: 'fr-warden', toDeviceId: 'fr-cargo-lift', groupId: 'fr-control-network', emblem: 'freight' }];
room('freight').puzzleClues.push({ ...plaque('fr-control-clue', 1870, 405, '운송반장 해제 → 승강기 동력'), groupId: 'fr-control-network', glyph: 'power' }, plaque('fr-ram-clue', 2010, 455, '무거운 화물도 무기입니다.'), plaque('fr-order-clue', 2710, 210, '화물 정지 명령 — 통제핵 직결', 'story'));

Object.assign(room('foundry'), {
  parTime: 295,
  enemies: [
    defender('fo-loading-walker', 'walker', 350, 620, { left: 290, right: 425, activationX: 210 }),
    defender('fo-heat-turret', 'turret', 2160, 620, { activationX: 1980 }),
    defender('fo-cooling-drone', 'drone', 4340, 420, { left: 4190, right: 4410, activationX: 4120 }),
  ],
});
room('foundry').puzzleClues.push(plaque('fo-control-memory', 1750, 330, '멈춘 것은 시간보다 먼저, 사람들의 일상이었다.', 'story'));

Object.assign(room('boiler'), {
  parTime: 250,
  enemies: [
    defender('bo-warmup-walker', 'walker', 330, 620, { left: 275, right: 420, activationX: 190 }),
    defender('bo-valve-turret', 'turret', 2600, 620, { activationX: 2350 }),
    defender('bo-upper-drone', 'drone', 3950, 400, { left: 3875, right: 4090, activationX: 3850 }),
  ],
});
room('boiler').puzzleClues.push(plaque('bo-command-memory', 3400, 430, '보호명령은 아직도 도시를 위험으로 읽는다.', 'story'));

Object.assign(room('observatory'), {
  parTime: 355,
  description: '감시기는 정지한 도시를 감시합니다. 균형과 운송을 복구한 뒤, 기계를 묶은 통제망을 끊으세요.',
  enemies: [
    defender('ob-entry-turret', 'turret', 390, 620, { activationX: 250, range: 340 }),
    defender('ob-observer', 'observer', 3070, 620, { groupId: 'ob-control-network', left: 2780, right: 3135, activationX: 2730, label: '감시기' }),
    defender('ob-return-walker', 'walker', 4050, 620, { left: 3920, right: 4100, activationX: 3890 }),
  ],
});
Object.assign(room('observatory').doors.find(door => door.id === 'ob-cargo-gate'), { enemyGroupId: 'ob-control-network', conditionMode: 'all' });
room('observatory').sections[1].hint = '화물을 저울에 남기고 감시기를 해제하세요. 반사탄으로 두 차폐 장치를 끄거나, 급강하 뒤 열린 핵을 타격합니다.';
room('observatory').puzzleClues.push({ ...plaque('ob-observer-clue', 2820, 395, '화물의 무게 + 감시기 해제 → 관문'), groupId: 'ob-control-network', glyph: 'signal' }, plaque('ob-shared-core', 3320, 405, '모든 방어기계는 하나의 초침에 묶여 있다.', 'story'));

Object.assign(room('heart'), {
  parTime: 300,
  description: '마지막 방어선 너머 중앙기관이 기다립니다. 두 저울에 무게를 나누고, 도시의 시간을 붙든 초침을 찾아가세요.',
  enemies: [
    defender('g4-first-turret', 'turret', 330, 620, { activationX: 180 }),
    defender('g4-high-drone', 'drone', 1190, 620, { left: 1000, right: 1480, activationX: 990 }),
    defender('g4-stair-walker', 'walker', 3450, 550, { left: 3410, right: 3490, activationX: 3300 }),
    defender('g4-last-turret', 'turret', 4290, 620, { activationX: 4230 }),
  ],
});
room('heart').puzzleClues.push(plaque('g4-last-command', 4160, 420, '봉인을 벗기면, 명령을 내리는 초침이 남는다.', 'story'));

Object.assign(room('engine'), {
  description: '유압 봉인을 파괴하고, 물리 도체추와 반사 중계기로 통제망을 끊으세요. 상부 접지판에서 최종명령을 멈춘 뒤 중앙 차단기를 내리면 도시의 시간이 다시 흐릅니다.',
  hint: '외피의 유압잠금 → 내부 도체추와 반사 중계기 → 상부 접지판. 마지막 중앙 차단기는 F입니다.',
  objective: '세 겹의 통제망을 끊고, 중앙 차단기를 내리세요',
  sections: [
    section('마지막 보호명령', 0, 400, '피스톤을 유압잠금에 유도하고 낙하선에서 벗어나세요. 신호가 열린 순간 반격합니다.'),
    section('세 겹의 통제망', 400, 1400, '새로 드러난 장치를 읽으세요. 도체추는 갈고리, 중계기는 반사탄, 상부 차폐는 접지판에 반응합니다.'),
    section('다시 흐르는 시간', 1400, 1800, '최종명령을 멈추고 중앙 차단기를 F로 내리면 출구가 열립니다.'),
  ],
  tutorials: [
    { x: 240, y: 465, text: '피스톤 → 유압잠금 · 낙하선 회피', kind: 'boss-warning' },
  ],
  playerMaxHp: 5,
  enemies: [],
});

// A solid, open-topped pipe sits on each optional service deck. A clear side
// landing splits the 90px deck + 58px pipe climb into two ordinary jumps.
const pipeEntrances = [
  { levelId: 'gatehouse', roomId: 'service-weight', x: 1960, floorY: 530, fromX: 1810, toX: 2040, supportId: 'g1-service-deck', landingX: 1855, approachX: 1750, approachFloorY: 620, fixture: 'storage', label: '추 작업실', connectedMachineId: 'g1-gate', pipePath: [{ x: 1960, y: 475 }, { x: 2040, y: 475 }, { x: 2040, y: 430 }, { x: 1660, y: 430 }, { x: 1660, y: 518 }] },
  { levelId: 'counterweight', roomId: 'service-sequence', x: 3090, floorY: 335, fromX: 2950, toX: 3160, supportId: 'g2-upper-bonus', landingX: 2990, approachX: 2910, approachFloorY: 420, fixture: 'switchboard', label: '신호 정비실', connectedMachineId: 'g2-workshop-lift', pipePath: [{ x: 3090, y: 280 }, { x: 3160, y: 280 }, { x: 3160, y: 385 }, { x: 2780, y: 385 }, { x: 2780, y: 580 }] },
  { levelId: 'pendulums', roomId: 'service-belt', x: 3340, floorY: 530, fromX: 3220, toX: 3430, supportId: 'g3-service-deck', landingX: 3260, approachX: 3178, approachFloorY: 620, fixture: 'storage', label: '배송 정비실', connectedMachineId: 'g3-ferry', pipePath: [{ x: 3340, y: 475 }, { x: 3430, y: 475 }, { x: 3430, y: 520 }, { x: 3185, y: 520 }, { x: 3185, y: 632 }] },
  { levelId: 'freight', roomId: 'service-hoist', x: 2720, floorY: 300, fromX: 2580, toX: 2790, supportId: 'fr-service-deck', landingX: 2620, approachX: 2510, approachFloorY: 390, fixture: 'hoist', label: '화물 보관소', connectedMachineId: 'fr-cargo-lift', pipePath: [{ x: 2720, y: 245 }, { x: 2790, y: 245 }, { x: 2790, y: 205 }, { x: 2430, y: 205 }, { x: 2430, y: 580 }] },
  { levelId: 'foundry', roomId: 'service-dual-load', x: 1880, floorY: 380, fromX: 1770, toX: 1970, supportId: 'fo-service-deck', landingX: 1800, approachX: 1715, approachFloorY: 470, fixture: 'storage', label: '두 회로 작업실', connectedMachineId: 'fo-cargo-gate', pipePath: [{ x: 1880, y: 325 }, { x: 1970, y: 325 }, { x: 1970, y: 270 }, { x: 1635, y: 270 }, { x: 1635, y: 350 }] },
  { levelId: 'boiler', roomId: 'service-balance', x: 3510, floorY: 530, fromX: 3390, toX: 3590, supportId: 'bo-service-deck', landingX: 3420, approachX: 3360, approachFloorY: 620, fixture: 'balance', label: '균형 작업실', connectedMachineId: 'bo-pressure-lift', pipePath: [{ x: 3510, y: 475 }, { x: 3590, y: 475 }, { x: 3590, y: 430 }, { x: 3695, y: 430 }, { x: 3695, y: 580 }] },
];
for (const entrance of pipeEntrances) {
  const { levelId, roomId, x, floorY, fromX, toX, supportId, landingX, approachX, approachFloorY, fixture, label, connectedMachineId, pipePath } = entrance;
  const level = room(levelId);
  const support = level.solids.find(solid => solid.id === supportId);
  if (support) Object.assign(support, { x: (fromX + toX) / 2, y: floorY + 9, w: toX - fromX, h: 18, kind: 'metal', oneWay: true });
  else level.solids.push({ id: supportId, x: (fromX + toX) / 2, y: floorY + 9, w: toX - fromX, h: 18, kind: 'metal', oneWay: true });
  const pipe = { rimY: floorY - 58, baseY: floorY, width: 104, height: 58 };
  level.portals = [{ id: `${levelId}-service-pipe`, kind: 'pipe', x, y: pipe.rimY - 23, w: pipe.width, h: pipe.height, radius: 60, pipe, roomId, label, supportId, connectedMachineId, pipePath,
    branch: { side: 'rear', fromX, toX, floorY, headerY: floorY - 175, landingX, approachX, approachFloorY, fixture } }];
}
room('gatehouse').teaching = {
  moveEndX: 275,
  jump: { obstacleId: 'g1-first-step', approachX: 275, landX: 440 },
  combat: { enemyId: 'g1-watchman', fromX: 430, toX: 570 },
  grapple: { anchorId: 'g1-anchor-a', fromX: 550, toX: 900, landingX: 980, catchFloorId: 'g1-training-catch' },
  leverId: 'g1-gate-lever', portalId: 'gatehouse-service-pipe',
};
room('gatehouse').tutorials = [
  { x: 155, y: 485, text: 'A · D 이동', kind: 'move' },
  { x: 500, y: 430, text: '클릭 · J 타격', kind: 'combat' },
  { x: 465, y: 475, text: 'SPACE 점프', kind: 'jump' },
  { x: 600, y: 405, text: 'E 고리 · W 감기', kind: 'grapple' },
  { x: 1110, y: 430, text: '탄이 닿기 직전, 클릭', kind: 'parry' },
  { x: 1420, y: 465, text: 'F 장치', kind: 'lever' },
  { x: 1855, y: 420, text: '앞 발판에서 점프 · 토관 위에서 ↓', kind: 'portal' },
  { x: 1940, y: 430, text: 'SHIFT · K 회피', kind: 'dash' },
  { x: 2290, y: 470, text: '금이 간 다리 · 멈추지 않기', kind: 'fragile' },
  { x: 3440, y: 385, text: '출구 →', kind: 'exit' },
];
room('gatehouse').objective = '오른쪽의 푸른 출구로 이동하세요';
Object.assign(room('freight').enemies.find(enemy => enemy.kind === 'warden'), { visualScale: 1, label: '운송반장' });
Object.assign(room('observatory').enemies.find(enemy => enemy.kind === 'observer'), {
  w: 156, h: 100, stompWidth: 82, visualScale: 1, label: '감시기',
  windup: 1.1, recovery: 1.9,
});
room('engine').boss.crownMaxHp = 6;

// Each chapter now ends after its own mechanical payoff. The old expedition
// appended the same belt / fragile bridge / hook exit to almost every room;
// cutting those tails preserves the physical puzzles and optional workshops
// while letting a cargo delivery, a ferry or a guardian be the actual climax.
const finishChapter = (id, width, exitX, floorY = 620) => {
  const level = room(id);
  level.width = width;
  level.solids = [...bounds(width), ...level.solids.filter(solid => !['wall-left', 'wall-right'].includes(solid.id)).flatMap(solid => {
    const left = Math.max(0, solid.x - solid.w / 2), right = Math.min(width, solid.x + solid.w / 2);
    return right > left ? [{ ...solid, x: (left + right) / 2, w: right - left }] : [];
  })];
  for (const key of ['props', 'anchors', 'conveyors', 'lifts', 'levers', 'doors', 'plates', 'fragiles', 'steamJets', 'hazards', 'enemies', 'checkpoints', 'tutorials', 'scenery', 'puzzleClues']) {
    level[key] = (level[key] || []).filter(item => item.x < width && item.x - (item.w || 0) / 2 < width);
  }
  level.exit = { ...level.exit, x: exitX, y: floorY - 75, w: 94, h: 150 };
};

finishChapter('counterweight', 3500, 3385, 500);
room('counterweight').enemies = room('counterweight').enemies.filter(item => item.id !== 'g2-stair-walker');
Object.assign(room('counterweight'), {
  parTime: 170, objective: '두 추로 저울을 채우고 상층으로 이동하세요',
  sections: [
    section('되찾은 무게', 0, 1450, '경비기를 해제하면 두 번째 추가 떨어집니다. 목표 10을 채우세요.'),
    section('위층으로', 1450, 2800, '역방향 벨트를 건너 승강기에 타세요. F로 움직입니다.'),
    section('작업실의 출구', 2800, 3500, '위쪽 토관은 선택 정비실입니다. 본선은 오른쪽 계단으로 이어집니다.'),
  ],
  checkpoints: [checkpoint('g2-check-a', 1270), checkpoint('g2-check-d', 2910, 420), checkpoint('g2-check-f', 3360, 500)],
});
Object.assign(room('counterweight').collectibles[4], { x: 3210, y: 405 });
Object.assign(room('counterweight').collectibles[5], { x: 3390, y: 410 });

finishChapter('pendulums', 3500, 3435);
room('pendulums').levers = room('pendulums').levers.filter(item => item.id !== 'g3-gate-lever');
Object.assign(room('pendulums'), {
  parTime: 175, objective: '흔들리는 발판 너머 운반차를 타세요',
  description: '몸무게가 발판의 각도를 바꿉니다. 흔들림을 넘으면 운반차가 출구까지 데려다줍니다.',
  sections: [
    section('흔들리는 바닥', 0, 1530, '발판에 착지해 각도를 읽으세요. 오른쪽 끝에서 다음 발판으로 뜁니다.'),
    section('마지막 진자', 1530, 2680, '세 번째 발판을 건넌 뒤 운반차에 올라타세요.'),
    section('회랑을 가로질러', 2680, 3500, 'F로 운반차를 출발시키세요. 도착하면 출구는 오른쪽입니다.'),
  ],
});
Object.assign(room('pendulums').collectibles[4], { x: 3200, y: 560 });
Object.assign(room('pendulums').collectibles[5], { x: 3410, y: 425 });

finishChapter('freight', 3300, 3210, 550);
Object.assign(room('freight'), {
  parTime: 190, objective: '운송반장을 멈추고 승강기 동력을 되찾으세요',
  hint: '벨트로 화물을 보내세요. 운송반장의 돌진은 상자로 막고, 장갑이 열렸을 때 타격하세요.',
  sections: [
    section('화물 배송', 0, 1730, 'F로 벨트를 오른쪽으로 돌리세요. 상자가 저울에 도착하면 문이 열립니다.'),
    section('운송반장', 1730, 2470, '화물 뒤에서 돌진을 기다리세요. 열린 장갑을 타격하면 승강기가 복구됩니다.'),
    section('동력이 돌아온 길', 2470, 3300, '상층의 F 레버로 관문을 여세요. 더 싸우지 않고 오른쪽 출구로 갈 수 있습니다.'),
  ],
  checkpoints: [checkpoint('fr-check-b', 1810), checkpoint('fr-check-e', 3130, 470)],
});
Object.assign(room('freight').collectibles[4], { x: 3000, y: 385 });
Object.assign(room('freight').collectibles[5], { x: 3210, y: 470 });
room('freight').puzzleClues.find(item => item.id === 'fr-ram-clue').text = '상자 뒤에서 돌진을 막으세요.';

finishChapter('foundry', 3750, 3650);
Object.assign(room('foundry'), {
  parTime: 220, objective: '주물을 냉각틀에 내려놓고 주조로를 건너세요',
  description: '승강기 위에서 길이 갈라집니다. 주물은 아래 냉각틀로, 수리공은 건너편 작업장으로 갑니다.',
  hint: '승강기로 올린 주물을 낮은 냉각틀에 내려놓으세요. 수리공은 홈을 뛰어넘어 관문으로 갑니다.',
  sections: [
    section('내려놓을 자리', 0, 1800, '승강기로 주물을 올린 뒤 냉각틀에 내려놓으세요. 홈에 들어가도 다시 올라올 수 있습니다.'),
    section('뜨거운 통로', 1800, 2800, '증기가 멎는 순간 다리로 들어가세요. 한 번에 끝까지 건넙니다.'),
    section('주조소 밖으로', 2800, 3750, '황동 고리로 마지막 틈을 넘으세요. 착지하면 출구입니다.'),
  ],
});
// The casting takes the lower route; its carrier takes the upper route. This
// shallow receiving tray uses gravity and the existing load sensor, and remains
// safe to enter and climb out of instead of adding another lethal cargo shaft.
Object.assign(room('foundry').solids.find(item => item.id === 'fo-upper-workshop'), floor('fo-upper-workshop', 1080, 1300, 390));
room('foundry').solids.push(floor('fo-cooling-tray', 1300, 1440, 480), floor('fo-workshop-right', 1440, 1700, 390));
Object.assign(room('foundry').plates.find(item => item.id === 'fo-cargo-plate'), { x: 1370, y: 485, w: 140, label: '냉각틀' });
Object.assign(room('foundry').puzzleClues.find(item => item.id === 'fo-loading-clue'), { x: 1370, y: 285, text: '주물은 아래 냉각틀로' });
room('foundry').tutorials.find(item => item.kind === 'cargo').text = '주물을 싣고 위층으로';
Object.assign(room('foundry').collectibles[4], { x: 3510, y: 500 });
Object.assign(room('foundry').collectibles[5], { x: 3690, y: 515 });

finishChapter('boiler', 4680, 4570);
room('boiler').hazards = room('boiler').hazards.filter(item => item.id !== 'bo-pit-b');
Object.assign(room('boiler').solids.find(item => item.id === 'bo-final-launch'), floor('bo-final-launch', 4500, 4680));
Object.assign(room('boiler'), {
  parTime: 220, objective: '압력을 조절해 관문에 동력을 보내세요',
  hint: '유입은 압력을 채우고 배기는 뺍니다. 계기의 안전 구간에서 배기를 닫고 동력을 연결하세요.',
  sections: [
    section('증기의 박자', 0, 1960, '증기는 몸을 밀어냅니다. 고요해질 때 건너거나 위로 뜨는 힘을 쓰세요.'),
    section('압력을 다루는 손', 1960, 3520, '계기를 보며 압력을 40~70으로 맞추세요. 배기를 닫고 동력 밸브를 열면 관문이 움직입니다.'),
    section('돌아온 온기', 3520, 4680, '승강기를 타고 올라가 역풍을 건너세요. 계단 아래가 출구입니다.'),
  ],
  checkpoints: [checkpoint('bo-check-b', 1700), checkpoint('bo-check-e', 3340), checkpoint('bo-check-g', 4400, 560)],
});
Object.assign(room('boiler').collectibles[5], { x: 4550, y: 530 });
for (const [id, label, role, x] of [['bo-valve-i', '유입', 'inlet', 2420], ['bo-valve-ii', '배기', 'exhaust', 2540], ['bo-valve-iii', '동력', 'power', 2660]]) {
  Object.assign(room('boiler').levers.find(item => item.id === id), { x, label, glyph: label, pressureRole: role, initial: false });
}
room('boiler').sequenceLocks = [];
room('boiler').pressureCircuits = [{
  id: 'bo-pressure', x: 2540, y: 400, inletId: 'bo-valve-i', exhaustId: 'bo-valve-ii', powerId: 'bo-valve-iii',
  initialPressure: 78, safeMin: 40, safeMax: 70, inletRate: 18, exhaustRate: 24, powerDraw: 6, holdTime: 1.1,
}];
const boilerGate = room('boiler').doors.find(item => item.id === 'bo-gate');
delete boilerGate.sequenceLockId;
boilerGate.pressureCircuitId = 'bo-pressure';
Object.assign(room('boiler').puzzleClues.find(item => item.id === 'bo-valve-clue'), {
  kind: 'pressure', x: 2540, y: 400, pressureId: 'bo-pressure',
  prompt: '유입은 채우고, 배기는 뺍니다. 안전 구간에서 배기를 닫고 동력을 보내세요.',
});
delete room('boiler').puzzleClues.find(item => item.id === 'bo-valve-clue').sequenceId;

finishChapter('observatory', 3520, 3430);
Object.assign(room('observatory'), {
  parTime: 240, objective: '화물을 보내고 감시기를 해제하세요',
  hint: '추를 왼쪽에 남겨 접점을 누르세요. 화물을 운반한 뒤 수호자의 급강하를 피하고 반격합니다.',
  sections: [
    section('기울어진 별자리', 0, 1730, '시소의 추를 왼쪽에 남기세요. 눌린 접점이 문을 엽니다.'),
    section('건너편으로', 1730, 2730, '화물을 운반차에 싣고 함께 건너세요. 도착하면 벨트로 끌어내립니다.'),
    section('감시기', 2730, 3520, '급강하를 피하면 핵이 열립니다. 화물이 저울에 있고 감시기가 멈추면 출구가 열립니다.'),
  ],
});
Object.assign(room('observatory').collectibles[4], { x: 3330, y: 470 });
Object.assign(room('observatory').collectibles[5], { x: 3450, y: 470 });
room('observatory').puzzleClues.find(item => item.id === 'ob-observer-clue').text = '급강하 회피 → 내려온 핵 타격';

// The final allocation asks the player to divide three finite weights between
// two circuits. One crate per scale is insufficient; 6 + 6 / 4 and 6 + 4 / 6
// are both valid physical solutions instead of one scripted answer.
Object.assign(room('heart'), {
  parTime: 260, objective: '세 추를 두 회로에 나누어 놓으세요',
  description: '첫 회로는 10, 다음 회로는 4가 필요합니다. 가진 추는 6, 6, 4. 필요한 무게를 남겨 두고 마지막 관문을 여세요.',
  hint: '두 저울의 목표를 함께 보세요. 어느 추를 남겨야 두 회로가 동시에 이어질까요?',
  props: [
    { id: 'g4-weight-a', kind: 'crate', x: 2740, y: 356, w: 64, h: 68, mass: 6, magnetic: true, label: '6' },
    { id: 'g4-weight-b', kind: 'crate', x: 2825, y: 356, w: 64, h: 68, mass: 6, magnetic: true, label: '6' },
    { id: 'g4-weight-c', kind: 'crate', x: 2980, y: 356, w: 54, h: 58, mass: 4, magnetic: true, label: '4' },
  ],
});
Object.assign(room('heart').plates[0], { x: 2850, w: 190, minMass: 10, requiredCount: 2, label: '동력 회로 · 목표 10' });
Object.assign(room('heart').plates[1], { x: 3030, w: 130, minMass: 4, requiredCount: 1, label: '제어 회로 · 목표 4' });
room('heart').props[2].y = 390 - room('heart').props[2].h / 2;
Object.assign(room('heart').puzzleClues.find(item => item.id === 'g4-balance-clue'), {
  x: 2925, y: 205, text: '필요한 무게를 두 회로에 남기세요.', requirements: ['10', '4'], requiredCount: 3,
});
room('heart').sections[1] = section('남겨 둘 무게', 1970, 3740, '가진 추는 6·6·4, 목표는 10과 4입니다. 두 회로가 함께 이어지도록 배분하세요.');
room('heart').tutorials.find(item => item.kind === 'lift').text = '세 추 · 두 회로 · 목표 10과 4';

// Explicit role data is also used by the stage selector and review tests.
const chapterRoles = {
  gatehouse: ['기본 조작', '짧은 도약과 반사', '안전한 연습'],
  counterweight: ['하중 합치기', '추 회수와 승강기', '신호 논리'],
  pendulums: ['균형과 관성', '진자와 운반차', '역방향 배송'],
  freight: ['환경 전투', '화물로 운송반장 차단', '상층 화물'],
  foundry: ['분리된 동선', '승강기와 낙하 적재', '두 회로 배분'],
  boiler: ['압력 조절', '유입·배기·동력 전달', '경첩의 균형'],
  observatory: ['관찰과 반격', '화물 운송과 급강하', '높은 부품'],
  heart: ['배운 기술의 조합', '세 추의 자원 배분', '연속 고리 부품'],
};
for (const [id, [focus, signature, optional]] of Object.entries(chapterRoles)) {
  room(id).pacing = { focus, signature, optional };
  room(id).collectiblePurpose = '부품은 작업대에서 수리 키트·방호판·장갑 보강으로 교환합니다.';
}

// Each exchange explains why the encounter happens. Combat clues stay in the
// machinery and live telegraphs, not in an opponent reciting its own solution.
room('freight').cinematics = {
  warden: { id: 'freight-intro', lines: [
    { speaker: '운송반장', text: '멈춰. 더는 화물 안 보낸다.' },
    { speaker: '수리공', text: '아래에선 아직 부품을 기다리고 있어.' },
    { speaker: '운송반장', text: '명령이야. 아무도 못 지나가.' },
    { speaker: '수리공', text: '누가 그런 명령을 내렸는데?' },
  ] },
};
room('observatory').cinematics = {
  observer: { id: 'observatory-intro', lines: [
    { speaker: '감시기', text: '아래층 기계가 다시 돌아가던데.' },
    { speaker: '수리공', text: '고장 난 채로 둘 순 없잖아.' },
    { speaker: '감시기', text: '그러다 탑이 무너지면 어쩌려고?' },
    { speaker: '수리공', text: '위에 가서 뭐가 문젠지 봐야겠어.' },
  ] },
};
room('engine').cinematics = {
  bossIntro: { id: 'engine-intro', lines: [
    { speaker: '중앙기관', text: '탑을 멈춘 뒤로 사고가 한 건도 안 났다.' },
    { speaker: '수리공', text: '아무도 꼼짝 못 하게 해 놨잖아.' },
    { speaker: '중앙기관', text: '다시 움직이게 둘 수는 없다.' },
    { speaker: '수리공', text: '밖에서 사람들이 기다려. 이제 그만 막아.' },
  ] },
  bossPhase2: { id: 'engine-phase-2', lines: [
    { speaker: '초침', text: '그건 도시를 지키려고 만든 거야.' },
    { speaker: '수리공', text: '사람들 가두는 데 쓰고 있었잖아.' },
  ] },
  bossPhase3: { id: 'engine-phase-3', lines: [
    { speaker: '초침', text: '이제 내려갈 길도 없어.' },
    { speaker: '수리공', text: '끝내고 내려갈 거야.' },
  ] },
};
export default LEVELS;

// Forward approaches keep the full collectible sprite (including its 31px glow
// and 3px bob) clear of walls, service decks, pipe bodies and closed gate frames.
// Exit rewards sit before the automatic transition and at walking pickup height.
const clearCollectiblePositions = {
  'g1-core-d': [2110, 520],
  'g2-core-d': [3090, 225], 'g2-core-e': [3215, 370], 'g2-core-f': [3285, 455],
  'g3-core-e': [3190, 580], 'g3-core-f': [3340, 410],
  'fr-core-b': [1610, 440], 'fr-core-c': [2620, 245], 'fr-core-d': [2835, 290], 'fr-core-e': [3035, 385], 'fr-core-f': [3115, 425],
  'fo-core-f': [2965, 575], 'bo-core-f': [4450, 515],
  'g4-core-c': [2780, 285],
  'ob-core-d': [3255, 575], 'ob-core-e': [1790, 575], 'ob-core-f': [3330, 575],
};
for (const level of LEVELS) {
  for (const collectible of level.collectibles) {
    const position = clearCollectiblePositions[collectible.id];
    if (position) [collectible.x, collectible.y] = position;
  }
}
