// BRASSBOUND — authored rooms. Every rectangle uses its centre position.
// The main route remains playable without collecting the three optional cores.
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

export default LEVELS;
