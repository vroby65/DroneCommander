const assert = require('node:assert/strict');
const test = require('node:test');
const { createAttempt, recordPersonalBest, passedAnyGate } = require('../js/flight-academy.js');

test('Free Flight recognizes a crossing through the opening from either side', () => {
    const near = { x: -1.625, y: 0.32, z: -0.8 };
    const far = { ...near, z: -1 };
    assert.ok(passedAnyGate(near, far));
    assert.ok(passedAnyGate(far, near));
    assert.equal(passedAnyGate(near, near), false);
    assert.equal(passedAnyGate({ ...near, y: 1 }, { ...far, y: 1 }), false);
    assert.equal(passedAnyGate({ ...near, x: -1 }, { ...far, x: -1 }), false);
    assert.equal(passedAnyGate(null, far), false);
});

function sample(attempt, { x = 0, y = 0.32, z = 0, heading = 0, speed = 0,
    phase = 'flying', elapsed = 0.1, collided = false } = {}) {
    return attempt.update({ x, y, z, altitude: y, heading, speed, phase, elapsed, collided });
}

test('a grounded sample alone cannot complete the first flight', () => {
    const attempt = createAttempt('takeoff');
    assert.equal(sample(attempt, { phase: 'grounded' }).result, null);
    sample(attempt);
    const { result } = sample(attempt, { x: 0.1, y: 0.04, phase: 'grounded' });
    assert.equal(result.passed, true);
    assert.equal(result.landingError, 0.1);
    assert.equal(result.score, 60);
});

test('hover scoring requires three continuous seconds within the target and speed limits', () => {
    const attempt = createAttempt('hover');
    for (let i = 0; i < 22; i++) sample(attempt);
    const slipped = sample(attempt, { speed: 0.3 });
    assert.ok(slipped.hoverSeconds < 3);
    assert.equal(slipped.progress, 0);
    for (let i = 0; i < 28; i++) sample(attempt);
    assert.equal(attempt.getState().progress, 0);
    for (let i = 0; i < 3; i++) sample(attempt);
    assert.equal(attempt.getState().progress, 1);
    assert.equal(sample(attempt, { y: 0.04, phase: 'grounded' }).result.passed, true);
});

test('orientation uses the shortest angle and requires both headings in order', () => {
    const attempt = createAttempt('orientation');
    for (let i = 0; i < 6; i++) sample(attempt, { heading: 180 });
    assert.equal(attempt.getState().progress, 0);
    for (let i = 0; i < 6; i++) sample(attempt, { heading: 91 });
    assert.equal(attempt.getState().progress, 1);
    for (let i = 0; i < 6; i++) sample(attempt, { heading: -179 });
    assert.equal(attempt.getState().progress, 2);
    assert.equal(sample(attempt, { y: 0.04, phase: 'grounded' }).result.passed, true);
});

test('the square counts each corner in order and checks altitude', () => {
    const attempt = createAttempt('square');
    sample(attempt);
    sample(attempt, { x: -0.75, z: -0.75 });
    assert.equal(attempt.getState().progress, 0);
    sample(attempt, { x: -0.75, y: 0.7 });
    assert.equal(attempt.getState().progress, 0);
    for (const [x, z] of [[-0.75, 0], [-0.75, -0.75], [0, -0.75], [0, 0]]) {
        sample(attempt, { x, z });
    }
    assert.equal(sample(attempt, { phase: 'grounded' }).result.passed, true);
});

test('the gate course ignores backward, out-of-order, and over-bar passes', () => {
    const attempt = createAttempt('gates');
    sample(attempt, { x: -1.625, y: 0.7, z: -0.7 });
    sample(attempt, { x: -1.625, y: 0.7, z: -1 });
    assert.equal(attempt.getState().progress, 0);
    sample(attempt, { x: -1.625, y: 0.3, z: -2.4 });
    assert.equal(attempt.getState().progress, 0);
    sample(attempt, { x: -1.625, y: 0.3, z: -0.5 });
    assert.equal(attempt.getState().progress, 0);
    sample(attempt, { x: -1.625, y: 0.3, z: -1.1 });
    assert.equal(attempt.getState().progress, 1);
    sample(attempt, { x: -1.625, y: 0.3, z: -7 });
    assert.equal(attempt.getState().progress, 5);
    assert.equal(sample(attempt, { x: -1.625, z: -7, phase: 'grounded' }).result.passed, true);
});

test('touchdown position sets precision landing error and an off-pad landing fails', () => {
    const attempt = createAttempt('precision');
    sample(attempt);
    sample(attempt, { x: -3.875, y: 0.113, z: -1.175, phase: 'landing' });
    const { result } = sample(attempt, { x: -3.475, y: 0.035, z: -1.175, phase: 'grounded' });
    assert.equal(result.passed, false);
    assert.ok(Math.abs(result.landingError - 0.4) < 1e-9);

    const successful = createAttempt('precision');
    sample(successful);
    assert.equal(sample(successful, { x: -3.875, y: 0.113, z: -1.175, phase: 'grounded' }).result.score, 100);
});

test('a collision ends the attempt once and cannot earn a personal best', () => {
    const attempt = createAttempt('takeoff');
    sample(attempt);
    const { result } = sample(attempt, { phase: 'collision', collided: true });
    assert.equal(result.collisions, 1);
    assert.equal(result.score, 0);
    assert.equal(sample(attempt, { phase: 'grounded' }).result, result);
    assert.deepEqual(recordPersonalBest({}, 'takeoff', result), {});
});

test('personal bests respect landing precision before speed', () => {
    const first = { passed: true, score: 96, landingError: 0.012, elapsed: 12 };
    const bests = recordPersonalBest({}, 'precision', first);
    assert.equal(bests.precision, first);
    assert.equal(recordPersonalBest(bests, 'precision', { ...first, landingError: 0.013, elapsed: 8 }), bests);
    assert.equal(recordPersonalBest(bests, 'precision', { ...first, landingError: 0.012, elapsed: 9 }).precision.elapsed, 9);
});
