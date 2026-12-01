const test = require('node:test');
const assert = require('node:assert/strict');
const {
    createMotion, stepMotion, gamepadControls, keyboardControls,
} = require('../js/manual-flight.js');

const close = (actual, expected, tolerance = 0.000001) => {
    assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);
};

function advance(state, heading, controls, frames, dt) {
    const displacement = [0, 0, 0];
    for (let frame = 0; frame < frames; frame++) {
        const step = stepMotion(state, heading, controls, dt);
        displacement[0] += step.x;
        displacement[1] += step.y;
        displacement[2] += step.z;
    }
    return displacement;
}

test('aircraft-relative controls follow the legacy heading convention', () => {
    const north = advance(createMotion(), 0, { forward: 1 }, 60, 1 / 60);
    const east = advance(createMotion(), 90, { forward: 1 }, 60, 1 / 60);
    const right = advance(createMotion(), 0, { right: 1 }, 60, 1 / 60);
    assert.ok(north[0] < 0);
    close(north[2], 0);
    close(east[0], 0);
    close(east[2], north[0]);
    close(right[2], north[0]);
});

test('neutral input brakes to hover and a delayed frame has bounded motion', () => {
    const motion = createMotion();
    advance(motion, 0, { forward: 1, up: 1, yaw: 1 }, 60, 1 / 60);
    assert.ok(motion.x < 0 && motion.y > 0 && motion.yaw > 0);
    advance(motion, 0, {}, 60, 1 / 60);
    assert.deepEqual(motion, createMotion());
    assert.deepEqual(stepMotion(createMotion(), 0, { forward: 1 }, 20),
        stepMotion(createMotion(), 0, { forward: 1 }, 0.05));
});

test('motion is consistent at 30 and 60 fps and diagonal input is limited', () => {
    const slow = createMotion();
    const fast = createMotion();
    const lowFps = advance(slow, 0, { right: 1, forward: 1 }, 30, 1 / 30);
    const highFps = advance(fast, 0, { right: 1, forward: 1 }, 60, 1 / 60);
    close(lowFps[0], highFps[0], 0.002);
    close(lowFps[2], highFps[2], 0.002);
    close(Math.hypot(fast.x, fast.z), Math.abs(createMotionAtTopSpeed().x));
});

function createMotionAtTopSpeed() {
    const motion = createMotion();
    advance(motion, 0, { forward: 1 }, 60, 1 / 60);
    return motion;
}

test('keyboard and standard controller map to Mode 2 with a neutral dead zone', () => {
    assert.deepEqual(keyboardControls(new Set(['KeyW', 'KeyA', 'ArrowUp', 'ArrowRight'])),
        { right: 1, up: 1, forward: 1, yaw: -1 });
    assert.deepEqual(gamepadControls({ mapping: 'standard', axes: [-1, -1, 1, -1] }),
        { right: 1, up: 1, forward: 1, yaw: -1 });
    assert.deepEqual(gamepadControls({ mapping: 'standard', axes: [0.01, -0.04, 0.1, 0] }),
        { right: 0, up: 0, forward: 0, yaw: 0 });
    assert.equal(gamepadControls({ mapping: '', axes: [1, 1, 1, 1] }), null);
});
