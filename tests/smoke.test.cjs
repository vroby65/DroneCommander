const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function smokeScene() {
    let now = 0;
    const context = vm.createContext({
        console,
        window: {},
        localStorage: { getItem: () => null },
        performance: { now: () => now }
    });
    const run = script => vm.runInContext(script, context);
    for (const file of ['libs/three.min.js', 'js/drone-commands.js']) {
        run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
    }
    run('scene = new THREE.Scene()');
    return { run, setTime: value => { now = value; } };
}

test('pad smoke starts at the visible center before the first sampled frame', () => {
    const { run, setTime } = smokeScene();
    run('startLaunchPadSmoke(new THREE.Vector3(0, 1.4, 0))');
    assert.equal(run('smokeGeometry.instanceCount'), 1);
    assert.equal(run('smokePositions.getX(0)'), 0);
    assert.equal(run('smokePositions.getZ(0)'), 0);
    assert.ok(Math.abs(run('smokePositions.getY(0) - launchPadHeight') - 0.05) < 0.001);

    setTime(1000);
    run('addSmokePoint(new THREE.Vector3(0, 10, 0))');
    assert.ok(run('smokeGeometry.instanceCount') > 2);
    assert.ok(run('smokePositions.getY(1) - smokePositions.getY(0)') <= 0.56);
    assert.equal(run('smokePositions.getY(smokeCount - 1)'), 9.75);
    assert.equal(run('smokeCloud.userData.noCollision'), true);

    run('clearSmokeTrail()');
    assert.equal(run('smokeGeometry.instanceCount'), 0);
    assert.equal(run('lastSmokeSample'), null);
});

test('smoke away from the pad is not drawn back to the origin', () => {
    const { run, setTime } = smokeScene();
    run('startLaunchPadSmoke(new THREE.Vector3(30, 2, 20))');
    assert.equal(run('smokeGeometry.instanceCount'), 0);
    setTime(1000);
    run('addSmokePoint(new THREE.Vector3(30, 20, 20))');
    assert.equal(run('smokeGeometry.instanceCount'), 1);
    assert.equal(run('smokePositions.getX(0)'), 30);
    assert.equal(run('smokePositions.getY(0)'), 19.75);
    assert.equal(run('smokePositions.getZ(0)'), 20);
});
