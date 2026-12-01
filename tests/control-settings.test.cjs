const assert = require('node:assert/strict');
const test = require('node:test');
const motion = require('../js/manual-flight.js');
const {
    loadSettings, remapKey, remapAxis, stickVector,
} = require('../js/control-settings.js');

test('settings restore defaults when missing or malformed and preserve valid preferences', () => {
    const defaults = loadSettings(null, true);
    assert.equal(defaults.touch, true);
    assert.deepEqual(defaults.keyboard, motion.defaultKeyboardBindings);
    assert.deepEqual(defaults.gamepad, motion.defaultGamepadBindings);

    const settings = {
        keyboard: remapKey(defaults.keyboard, 'forward', 'KeyI'),
        gamepad: remapAxis(defaults.gamepad, 'forward', 1),
        touch: false,
    };
    assert.deepEqual(loadSettings(JSON.stringify(settings), true), settings);
    assert.deepEqual(loadSettings('broken', true), defaults);
    assert.deepEqual(loadSettings(JSON.stringify({
        keyboard: { ...settings.keyboard, forward: 'Tab' },
        gamepad: { ...settings.gamepad, up: { axis: 1, reverse: false } },
        touch: 'false',
    }), true), defaults);
});

test('keyboard remapping swaps a conflicting binding and rejects reserved keys', () => {
    const keys = motion.defaultKeyboardBindings;
    const swapped = remapKey(keys, 'forward', 'KeyW');
    assert.equal(swapped.forward, 'KeyW');
    assert.equal(swapped.up, 'ArrowUp');
    assert.equal(keys.forward, 'ArrowUp');
    assert.equal(remapKey(swapped, 'up', 'Tab'), swapped);
    assert.equal(remapKey(swapped, 'up', 'Space'), swapped);
    assert.deepEqual(motion.keyboardControls(new Set(['KeyW', 'ArrowUp']), swapped),
        { right: 0, up: 1, forward: 1, yaw: 0 });
    assert.deepEqual(motion.keyboardControls(new Set(['KeyW', 'ArrowDown']), swapped),
        { right: 0, up: 0, forward: 0, yaw: 0 });
});

test('gamepad remapping swaps axes, honours inversion and preserves neutral dead zones', () => {
    const defaults = motion.defaultGamepadBindings;
    const bindings = remapAxis(defaults, 'forward', 0);
    assert.equal(bindings.forward.axis, 0);
    assert.equal(bindings.yaw.axis, 3);
    assert.equal(defaults.forward.axis, 3);
    assert.equal(remapAxis(bindings, 'yaw', 4), bindings);
    bindings.forward = { ...bindings.forward, reverse: true };
    assert.deepEqual(motion.gamepadControls({ mapping: 'standard', axes: [1, -1, 1, -1] }, bindings),
        { right: 1, up: 1, forward: -1, yaw: 1 });
    assert.deepEqual(motion.gamepadControls({ mapping: 'standard', axes: [0.05, -0.1, 0.1, 0] }, bindings),
        { right: 0, up: 0, forward: 0, yaw: 0 });
    assert.equal(motion.gamepadControls({ mapping: '', axes: [1, -1, 1, -1] }, bindings), null);
});

test('touch stick has a centred dead zone, proportional motion and a circular limit', () => {
    assert.deepEqual(stickVector(0, 0, 40), { x: 0, y: 0 });
    assert.deepEqual(stickVector(2, -1, 40), { x: 0, y: 0 });
    assert.deepEqual(stickVector(80, 0, 40), { x: 1, y: 0 });
    const diagonal = stickVector(80, -80, 40);
    assert.ok(Math.abs(diagonal.x - Math.SQRT1_2) < 1e-9);
    assert.ok(Math.abs(diagonal.y + Math.SQRT1_2) < 1e-9);
    const partial = stickVector(0, -20, 40);
    assert.ok(partial.y < 0 && partial.y > -1);
    assert.deepEqual(stickVector(1, 1, 0), { x: 0, y: 0 });
});
