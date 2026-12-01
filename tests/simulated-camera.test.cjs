const { test } = require('node:test');
const assert = require('node:assert/strict');
const { topDownFrame } = require('../js/simulated-camera.js');

test('camera readback flips WebGL rows into top-left RGBA pixel order', () => {
    const source = Uint8Array.from([
        30, 31, 32, 255, 40, 41, 42, 255,
        10, 11, 12, 255, 20, 21, 22, 255
    ]);
    const frame = topDownFrame(source, 2, 2);
    assert.deepEqual([frame.width, frame.height], [2, 2]);
    assert.deepEqual([...frame.pixels], [
        10, 11, 12, 255, 20, 21, 22, 255,
        30, 31, 32, 255, 40, 41, 42, 255
    ]);
    assert.equal(source[0], 30);
    assert.notEqual(frame.pixels.buffer, source.buffer);
});
