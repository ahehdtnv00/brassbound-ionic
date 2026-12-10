// Optional maintenance annexes. They share the normal Matter world and input
// rules, have no chapter exit, and always retain their entrance return pipe.
const floor = (id, left, right, top = 620) => ({ id, x: (left + right) / 2, y: top + 100, w: right - left, h: 200, kind: 'stone' });
const walls = width => [{ id: 'left-wall', x: -35, y: 450, w: 70, h: 900, kind: 'stone' }, { id: 'right-wall', x: width + 35, y: 450, w: 70, h: 900, kind: 'stone' }];
const cargo = (id, x, top = 620) => ({ id, kind: 'crate', x, y: top - 34, w: 64, h: 68, mass: 6, label: '6', magnetic: true });
const plate = (id, x, top = 620, extra = {}) => ({ id, x, y: top + 5, w: 180, h: 10, minMass: 4, requiredCount: 1, ...extra });
const lever = (id, x, top = 620, extra = {}) => ({ id, x, y: top - 40, radius: 95, initial: false, ...extra });
const reward = (id, x, top, kind, requires) => ({ id, x, y: top - 50, r: 24, kind, amount: kind === 'repair' ? 2 : 1, requires });
const base = (id, name, width, description) => ({
  id, name, subtitle: 'MAINTENANCE ANNEX', sideRoom: true, difficulty: '선택 정비',
  width, height: 900, spawn: { x: 130, y: 537 }, parTime: 999,
  description, hint: description, objective: description, theme: 'verdigris', accent: '#a8cdbd', music: 'explore',
  sections: [{ name, from: 0, to: width, hint: description }],
  solids: walls(width), props: [], enemies: [], anchors: [], hazards: [], plates: [], doors: [],
  levers: [], sequenceLocks: [], conveyors: [], lifts: [], fragiles: [], steamJets: [],
  collectibles: [], checkpoints: [], tutorials: [], puzzleClues: [], rewardPickups: [],
  portals: [{ id: `${id}-return`, x: 130, y: 565, w: 100, h: 110, radius: 65, return: true, label: '본선으로 돌아가기' }],
  scenery: [{ kind: 'pipe', x: 120, y: 300, h: 360 }, { kind: 'gear', x: width - 170, y: 255, r: 135 }],
});

const weight = base('service-weight', '추를 남기는 작업실', 1120, '상자를 저울 위에 남기면 수리 키트 보관함이 열립니다. 입구 토관 위에서 ↓ 또는 F로 돌아갑니다.');
weight.solids.push(floor('sw-floor', 0, 1120));
weight.props.push(cargo('sw-cargo', 400));
weight.plates.push(plate('sw-scale', 680));
weight.rewardPickups.push(reward('sw-repair-kit', 940, 620, 'repair', { plateId: 'sw-scale' }));
weight.puzzleClues.push({ id: 'sw-weight-clue', kind: 'weight', x: 650, y: 430, plateId: 'sw-scale', requiredCount: 1, text: '추를 남겨 두세요.' });
weight.tutorials.push({ x: 440, y: 465, text: '상자 → 저울 → 수리 키트', kind: 'weight' });

const sequence = base('service-sequence', '끊어진 신호실', 1180, '두 명판을 함께 읽으세요. I보다 III가 먼저, II는 마지막입니다. 순서를 찾아 밸브를 돌리면 보호막을 얻습니다.');
sequence.solids.push(floor('ss-floor', 0, 1180));
sequence.levers.push(...[['i', 'I', 370], ['ii', 'II', 535], ['iii', 'III', 700]].map(([id, glyph, x]) => lever(`ss-valve-${id}`, x, 620, { kind: 'valve', glyph, label: `밸브 ${glyph}` })));
sequence.sequenceLocks.push({ id: 'ss-order', levers: ['ss-valve-iii', 'ss-valve-i', 'ss-valve-ii'] });
sequence.rewardPickups.push(reward('ss-capacitor', 985, 620, 'capacitor', { sequenceId: 'ss-order' }));
sequence.puzzleClues.push({ id: 'ss-order-clue', kind: 'sequence', x: 535, y: 420, sequenceId: 'ss-order', concealOrder: true, prompt: 'I보다 III가 먼저 · II는 마지막' });

const belt = base('service-belt', '역방향 배송실', 1380, '방향 레버를 바꾸어 화물을 오른쪽 저울로 보내세요. 상자의 실제 하중이 보관함을 엽니다.');
belt.solids.push(floor('sb-start', 0, 360), floor('sb-under-belt', 360, 900, 660), floor('sb-arrival', 900, 1380));
belt.props.push(cargo('sb-cargo', 650));
belt.levers.push(lever('sb-direction', 310, 620, { label: '배송 방향', glyph: '↔' }));
belt.conveyors.push({ id: 'sb-belt', x: 630, y: 630, w: 540, h: 20, speed: 125, offSpeed: -105, leverId: 'sb-direction' });
belt.plates.push(plate('sb-scale', 1050));
belt.rewardPickups.push(reward('sb-repair-kit', 1230, 620, 'repair', { plateId: 'sb-scale', leverIds: ['sb-direction'] }));
belt.puzzleClues.push({ id: 'sb-flow-clue', kind: 'direction', x: 310, y: 430, leverId: 'sb-direction', text: '화물을 오른쪽으로' });

const hoist = base('service-hoist', '상층 화물 보관소', 1460, '화물과 함께 승강기에 올라 F. 위층 저울에 주물을 남기면 축전기를 꺼낼 수 있습니다.');
hoist.solids.push(floor('sh-start', 0, 280), floor('sh-under-belt', 280, 520, 660), floor('sh-shaft', 520, 700, 720), floor('sh-upper', 700, 1460, 430));
hoist.props.push(cargo('sh-cargo', 350));
hoist.conveyors.push({ id: 'sh-loading-belt', x: 400, y: 630, w: 240, h: 20, speed: 85 });
hoist.lifts.push({ id: 'sh-hoist', x: 610, y: 632, w: 180, h: 24, axis: 'y', travel: -190, period: 7, endpointPause: 2, leverId: 'sh-motor', magnetic: false });
hoist.levers.push(lever('sh-motor', 575, 620, { radius: 135, label: '화물 승강기', parentLiftId: 'sh-hoist', localOffset: { x: -35, y: -52 } }));
hoist.plates.push(plate('sh-upper-scale', 1030, 430));
hoist.rewardPickups.push(reward('sh-capacitor', 1270, 430, 'capacitor', { plateId: 'sh-upper-scale', leverIds: ['sh-motor'] }));
hoist.puzzleClues.push({ id: 'sh-cargo-clue', kind: 'weight', x: 410, y: 435, plateId: 'sh-upper-scale', requiredCount: 1, text: '화물도 함께 올라갑니다.' });

const dual = base('service-dual-load', '두 회로의 정비실', 1520, '상자 두 개를 서로 다른 저울에 나누어 놓으세요. 두 회로가 함께 이어져야 수리 키트를 꺼낼 수 있습니다.');
dual.music = 'tension';
dual.solids.push(floor('sd-floor', 0, 1520));
dual.props.push(cargo('sd-cargo-a', 420), cargo('sd-cargo-b', 820));
dual.plates.push(plate('sd-scale-a', 600, 620, { w: 150 }), plate('sd-scale-b', 1040, 620, { w: 150 }));
dual.rewardPickups.push(reward('sd-repair-kit', 1320, 620, 'repair', { plateIds: ['sd-scale-a', 'sd-scale-b'] }));
dual.puzzleClues.push({ id: 'sd-two-circuits', kind: 'weight', x: 790, y: 410, plateIds: ['sd-scale-a', 'sd-scale-b'], requiredCount: 2, text: '한 판에 하나씩' });

const balance = base('service-balance', '경첩을 맞추는 작업실', 1540, '시소 위 추를 왼쪽에 남겨 접점을 누르세요. 아래의 정비 바닥에서는 왼쪽으로 돌아 올라갈 수 있습니다.');
balance.music = 'tension';
// The 60px clearance beside the beam is a real return shaft. A repairer can
// jump out of the lower service floor without hitting the weighted beam above.
balance.solids.push(floor('sx-start', 0, 600), floor('sx-service-floor', 600, 1080, 700), floor('sx-right-stop', 1010, 1080), floor('sx-arrival', 1080, 1540));
balance.props.push(
  { id: 'sx-beam', kind: 'plank', x: 870, y: 570, w: 420, h: 24, mass: 8, magnetic: false, friction: .65, frictionStatic: 1, angularSpring: 4, angularDamping: 60, pivot: { x: 870, y: 570 } },
  { ...cargo('sx-counterweight', 870), y: 522, friction: .45, frictionStatic: .8 },
);
balance.plates.push(plate('sx-contact', 710, 620, { w: 100, balanceBeamId: 'sx-beam' }));
balance.rewardPickups.push(reward('sx-capacitor', 1370, 620, 'capacitor', { plateId: 'sx-contact' }));
balance.puzzleClues.push({ id: 'sx-balance-clue', kind: 'weight', x: 870, y: 385, plateId: 'sx-contact', requiredCount: 1, text: '추를 왼쪽에 남기세요.' });

const connections = [
  [weight, 'gatehouse', '시계탑 입구', 'sw-floor', 'storage'],
  [sequence, 'counterweight', '저울의 방', 'ss-floor', 'switchboard'],
  [belt, 'pendulums', '진자의 회랑', 'sb-start', 'storage'],
  [hoist, 'freight', '운송로', 'sh-start', 'hoist'],
  [dual, 'foundry', '주조소', 'sd-floor', 'storage'],
  [balance, 'boiler', '증기기관실', 'sx-start', 'balance'],
];
for (const [room, levelId, levelName, supportId, fixture] of connections) {
  room.connection = { levelId, portalId: `${levelId}-service-pipe`, label: levelName, fixture };
  Object.assign(room.portals[0], { kind: 'pipe', x: 130, y: 539, w: 104, h: 58, pipe: { rimY: 562, baseY: 620, width: 104, height: 58 }, label: `${levelName} 복귀`, supportId,
    branch: { side: 'rear', fromX: 40, toX: 250, floorY: 620, headerY: 445, landingX: 230, approachX: 250, approachFloorY: 620, fixture },
    pipePath: [{ x: 130, y: 565 }, { x: 55, y: 565 }, { x: 55, y: 460 }, { x: 20, y: 460 }],
  });
  const kind = room.rewardPickups[0].kind;
  room.optionalChallenge = true;
  room.rewardLabel = kind === 'repair' ? '수리 키트 1개 · 체력 2 회복' : '보호막 1개 · 피해 한 번 방어';
  room.objective = `${room.rewardLabel} — 언제든 입구 토관으로 돌아갈 수 있습니다.`;
}

export const BONUS_ROOMS = Object.fromEntries(connections.map(([room]) => [room.id, room]));
export default BONUS_ROOMS;
