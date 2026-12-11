import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../levels.js';
import { PHYSICS } from '../game-physics.js';

// The renderer uses a 31px glow and a +/-3px vertical bob. Check the full
// visible reward, not only its centre or the 19px collection definition.
const VISIBLE_RADIUS = 34;
const rectangleDistance = (point, rectangle) => Math.hypot(
  Math.max(Math.abs(point.x - rectangle.x) - rectangle.w / 2, 0),
  Math.max(Math.abs(point.y - rectangle.y) - rectangle.h / 2, 0),
);

test('all 48 authored parts clear platforms, closed doors, pipe bodies and initial cargo', () => {
  let checked = 0;
  for (const level of LEVELS.filter(level => !level.boss)) {
    const rectangles = [
      ...level.solids, ...(level.doors || []), ...(level.conveyors || []), ...(level.lifts || []),
      ...(level.props || []).filter(prop => prop.w && prop.h),
      ...(level.portals || []).map(portal => ({
        id: portal.id, x: portal.x, y: (portal.pipe.rimY + portal.pipe.baseY) / 2,
        w: portal.pipe.width, h: portal.pipe.height,
      })),
    ];
    for (const part of level.collectibles) {
      checked++;
      for (const solid of rectangles) {
        assert.ok(rectangleDistance(part, solid) >= VISIBLE_RADIUS,
          `${part.id}: the complete sprite/glow must not be buried in ${solid.id}`);
      }
      for (const prop of (level.props || []).filter(prop => prop.r)) {
        assert.ok(Math.hypot(part.x - prop.x, part.y - prop.y) >= prop.r + VISIBLE_RADIUS,
          `${part.id}: clear the initial pendulum body ${prop.id}`);
      }
    }
  }
  assert.equal(checked, 48, 'inspect every part in all eight exploration rooms');
});

test('every part is visibly before its exit frame and the automatic transition boundary', () => {
  for (const level of LEVELS.filter(level => !level.boss)) {
    // _drawExit adds 22px to the authored width; _checkProgress uses 70% of
    // player width for the overlap that starts the automatic transition.
    const frameLeft = level.exit.x - (level.exit.w + 22) / 2;
    const transitionX = level.exit.x - level.exit.w / 2 - PHYSICS.playerWidth * .35;
    for (const part of level.collectibles) {
      assert.ok(part.x + VISIBLE_RADIUS <= frameLeft,
        `${part.id}: show the complete reward before the visible exit frame`);
      assert.ok(part.x < transitionX,
        `${part.id}: reaching the reward centre must not first leave the room`);
    }
  }
});
