const assert = require('node:assert/strict');
const test = require('node:test');
const ghost = require('../js/academy-ghost.js');
const { createAttempt, mount, readBests } = require('../js/flight-academy.js');

const pose = (x = 0, heading = 0) => ({ x, y: 0.32, z: 0, heading });
const makeSample = (overrides = {}) => ({
    mode: 'academy', scenario: 'campo.json', ready: true, phase: 'flying',
    ...pose(), altitude: 0.32, speed: 0, elapsed: 0.1, ...overrides
});

test('recording stays bounded while retaining takeoff and the final touchdown', () => {
    const recording = ghost.createReplayTrack();
    recording.record(0, pose());
    for (let frame = 1; frame < 120000; frame++) {
        recording.record(frame / 60, pose(frame / 1200));
    }
    const track = recording.finish(2000, pose(100));
    assert.ok(track.length <= 900);
    assert.equal(ghost.isReplayTrack(track), true);
    assert.deepEqual(ghost.replayPoseAt(track, 0), pose());
    assert.deepEqual(ghost.replayPoseAt(track, 2000), pose(100));
    assert.equal(ghost.replayPoseAt(track, 2000.01), null);
});

test('replay interpolates positions and takes the short turn across north', () => {
    const track = [[0, 0, 0, 0, 350], [1, 2, 1, 4, 10]];
    assert.deepEqual(ghost.replayPoseAt(track, 0.5), { x: 1, y: 0.5, z: 2, heading: 0 });
    assert.deepEqual(ghost.replayPoseAt(track, 0.25), { x: 0.5, y: 0.25, z: 1, heading: 355 });
    assert.equal(ghost.replayPoseAt(track, -1), null);
});

test('successful attempts capture a track while collided attempts do not', () => {
    const successful = createAttempt('takeoff');
    successful.update(makeSample({ phase: 'grounded', y: 0.04 }));
    successful.update(makeSample({ x: -0.08 }));
    successful.update(makeSample({ x: -0.14 }));
    const { result } = successful.update(makeSample({ phase: 'grounded', x: -0.12, y: 0.04 }));
    assert.equal(result.passed, true);
    assert.equal(ghost.isReplayTrack(result.track), true);
    assert.equal(ghost.replayPoseAt(result.track, 0).y, 0.04);
    assert.equal(ghost.replayPoseAt(result.track, result.elapsed).x, -0.12);

    const collided = createAttempt('takeoff');
    collided.update(makeSample());
    const crashed = collided.update(makeSample({ phase: 'collision', collided: true })).result;
    assert.equal(crashed.track, undefined);
});

test('saved best scores survive older records and invalid replay payloads', () => {
    const original = { passed: true, score: 94, elapsed: 1, landingError: 0.015 };
    const getItem = () => JSON.stringify({
        takeoff: original,
        hover: { ...original, track: [[0, 0, 0, 0, 0], [0, 1, 1, 1, 0]] },
        precision: { ...original, track: [[0, 0, 0, 0, 0], [1, 1, 1, 1, 0]] }
    });
    const bests = readBests({ getItem });
    assert.deepEqual(bests.takeoff, original);
    assert.deepEqual(bests.hover, original);
    assert.equal(ghost.isReplayTrack(bests.precision.track), true);
});

test('the ghost is opt-in, plays only during a retry, and clears on mode exit', async t => {
    const priorWindow = global.window;
    t.after(() => {
        if (priorWindow === undefined) delete global.window;
        else global.window = priorWindow;
    });

    const previousBest = {
        passed: true, score: 100, elapsed: 1, landingError: 0,
        track: [[0, 0, 0.04, 0, 0], [1, -1, 0.32, 0, 180]]
    };
    global.window = {
        addEventListener() {},
        localStorage: {
            getItem: () => JSON.stringify({ takeoff: previousBest }),
            setItem() {}
        }
    };

    function element(tag) {
        return {
            tag, children: [], listeners: {},
            append(child) { this.children.push(child); },
            setAttribute() {},
            addEventListener(event, listener) { this.listeners[event] = listener; }
        };
    }
    const root = { ...element('section'), ownerDocument: { createElement: element } };
    const academy = mount(root, { onStart: async () => true });
    const actions = root.children.find(child => child.className === 'academy-actions');
    const start = actions.children[0];
    const control = root.children.find(child => child.className === 'academy-ghost-toggle');
    const toggle = control.children[0].children[0];
    assert.equal(academy.getGhostPose(), null);
    await start.listeners.click();
    academy.update(makeSample());
    assert.equal(academy.getGhostPose(), null);
    toggle.checked = true;
    toggle.listeners.change();
    assert.ok(academy.getGhostPose().x < 0);
    academy.update(makeSample({ mode: 'flight' }));
    assert.equal(academy.getGhostPose(), null);
    academy.update(makeSample());
    assert.equal(academy.getGhostPose(), null);
});
