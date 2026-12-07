const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({ console });
for (const file of ['three.min.js', 'OBJLoader.js', 'MTLLoader.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'libs', file), 'utf8'), context);
}
const THREE = context.THREE;

function loadScenery(detail) {
    const materials = new THREE.MTLLoader().parse(
        fs.readFileSync(path.join(root, 'models', detail.material), 'utf8'), '');
    const model = new THREE.OBJLoader().setMaterials(materials).parse(
        fs.readFileSync(path.join(root, 'models', detail.model), 'utf8'));
    model.updateMatrixWorld(true);
    return { model, materials };
}

for (const name of ['campo', 'citta', 'metropoli', 'isola']) {
    test(`${name}: scenery loads with local materials and a clear take-off area`, () => {
        const data = JSON.parse(fs.readFileSync(path.join(root, 'backgrounds', `${name}.json`)));
        assert.ok(fs.existsSync(path.join(root, 'textures', data.groundTexture)));
        const detail = data.objects.find(item => item.model === `details-${name}.obj`);
        assert.ok(detail, 'scenario must include its new scenery');
        for (const item of data.objects) {
            for (const key of ['model', 'material']) {
                assert.ok(fs.existsSync(path.join(root, 'models', item[key])), item[key]);
            }
        }
        const { model, materials } = loadScenery(detail);
        let vertices = 0;
        model.traverse(mesh => {
            if (!mesh.isMesh) return;
            vertices += mesh.geometry.attributes.position.count;
            assert.ok([...mesh.geometry.attributes.position.array].every(Number.isFinite));
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            assert.ok(mats.every(mat => mat && mat.name && materials.materialsInfo[mat.name]));
        });
        assert.ok(vertices > 300 && vertices < 45000, `lightweight scenery: ${vertices} vertices`);
        const ray = new THREE.Raycaster();
        const landmarks = {
            campo: [-125, 15, 38],
            citta: [85, -75, 20],
            metropoli: [-185, -112, 20],
            isola: [112, -20, 25]
        };
        const [lx, lz, height] = landmarks[name];
        ray.set(new THREE.Vector3(lx, 1000, lz), new THREE.Vector3(0, -1, 0));
        const hit = ray.intersectObject(model, true)[0];
        assert.ok(hit && hit.point.y >= height, `${name}: new landmark has a collision surface`);
        const outerLandmarks = {
            campo: [-65, -275, 30],
            citta: [190, 165, 0.5],
            metropoli: [-310, -150, 0.5],
            isola: [85, 125, 4]
        };
        const [ox, oz, outerHeight] = outerLandmarks[name];
        ray.set(new THREE.Vector3(ox, 1000, oz), new THREE.Vector3(0, -1, 0));
        const outerHit = ray.intersectObject(model, true)[0];
        assert.ok(outerHit && outerHit.point.y >= outerHeight,
            `${name}: scenery extends into the outer flight area`);
        for (const x of [-20, 0, 20]) {
            for (const z of [-20, 0, 20]) {
                ray.set(new THREE.Vector3(x, 1000, z), new THREE.Vector3(0, -1, 0));
                assert.equal(ray.intersectObject(model, true).length, 0, `take-off area ${x},${z}`);
            }
        }
    });
}

test('campo: fly through the training course and land under a gate or on the pad', () => {
    const { model } = loadScenery({ model: 'details-campo.obj', material: 'scenery.mtl' });
    const frames = [];
    Object.assign(context, {
        model,
        localStorage: { getItem: () => null },
        window: {},
        performance: { now: () => 0 },
        requestAnimationFrame: callback => frames.push(callback),
        clearInterval: () => {},
        updateStatus: () => {},
        console: { warn: () => {} }
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'js', 'drone-commands.js'), 'utf8'), context);
    const run = code => vm.runInContext(code, context);
    run(`
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000));
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = 2;
        registerCollisionMesh(ground);
        registerGroundMesh(ground);
    `);
    assert.ok(Math.abs(run('getSafeAltitudeAt(0, 0)') - 3.4) < 0.001,
        'the terrain transform is applied before the first collision check');
    run(`
        ground.position.y = 0;
        ground.updateMatrixWorld(true);
        collectCollisionMeshes(model);
        drone = { mesh: new THREE.Object3D(), flying: true, altitude: 10 };
        drone.mesh.position.set(0, 10, 0);
        rememberSafeDronePosition();
    `);

    for (const [x, y, z] of [
        [-65, 10, -24], [-65, 10, -35], [-65, 10, -300],
        [-65, 10, -333], [-65, 10, -370], [-135, 10, -370], [-135, 10, -305],
        [-175, 10, -252], [-135, 10, -199], [-175, 10, -146],
        [-135, 10, -93], [-155, 10, -47]
    ]) {
        assert.equal(run(`setDroneFlightPosition(${x}, ${y}, ${z})`), true,
            `clear waypoint ${x},${y},${z}`);
        run('enforceTerrainCollision()');
        assert.equal(run('drone.mesh.position.y'), y);
    }
    assert.ok(Math.abs(run('getSafeAltitudeAt(-155, -47, 10)') - 4.52) < 0.001);
    assert.ok(Math.abs(run('getSafeAltitudeAt(-65, -35, 10)') - 1.4) < 0.001);
    assert.equal(run('getSafeAltitudeAt(-65, -35, 40)'), 32.4);

    assert.equal(run('getReturnPath(new THREE.Vector3(15, 10, 15)).length'), 1,
        'the return uses a straight route when it is clear');
    for (const start of [[-65, 10, -333], [-65, 10, -370], [-140, 10, -199]]) {
        run(`
            drone.mesh.position.set(${start.join(',')});
            drone.altitude = ${start[1]};
            rememberSafeDronePosition();
        `);
        const path = run('getReturnPath(drone.mesh.position).map(point => point.toArray())');
        assert.ok(path.length > 1, `return from ${start} avoids the obstacles on the direct route`);
        for (const point of path) {
            assert.equal(run(`setDroneFlightPosition(${point.join(',')})`), true,
                `return from ${start} via ${point}`);
        }
        assert.deepEqual(Array.from(run('drone.mesh.position.toArray()')), [0, 10, 0]);
    }

    for (const [start, end] of [
        [[-81, 10, -20], [-81, 10, -50]], // a frame that crosses a post
        [[-65, 30, -20], [-65, 30, -50]], // a frame that crosses the crossbar
        [[-65, 10, -331], [-65, 23, -331]], // climb through the tunnel roof
        [[-189, 10, -252], [-125, 10, -252]] // cross a slalom pylon
    ]) {
        run(`
            drone.mesh.position.set(${start.join(',')});
            drone.altitude = ${start[1]};
            drone.flying = true;
            rememberSafeDronePosition();
        `);
        assert.equal(run(`setDroneFlightPosition(${end.join(',')})`), false);
        assert.deepEqual(Array.from(run('drone.mesh.position.toArray()')), start);
        assert.equal(run('collisionEmergencyActive'), true);
        assert.equal(frames.length, 1);
        frames.shift()(300);
        assert.equal(run('drone.flying'), false);
        assert.ok(Math.abs(run('drone.altitude') - 1.4) < 0.001);
    }
});

test('scenery: empty space below a canopy is clear, solid faces still collide', () => {
    const world = vm.createContext({ THREE, console, localStorage: { getItem: () => null }, window: {} });
    vm.runInContext(fs.readFileSync(path.join(root, 'js', 'drone-commands.js'), 'utf8'), world);
    const run = script => vm.runInContext(script, world);
    run(`
        const put = (geometry, x, y, z) => {
            const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
            mesh.position.set(x, y, z);
            if (mesh.geometry.type === 'PlaneGeometry') mesh.rotation.x = -Math.PI / 2;
            mesh.updateMatrixWorld(true);
            return mesh;
        };
        const terrain = put(new THREE.PlaneGeometry(200, 200), 0, 0, 0);
        registerGroundMesh(terrain);
        registerCollisionMesh(terrain);
        registerCollisionMesh(put(new THREE.BoxGeometry(20, 6, 40), 0, 32, 0));
        registerCollisionMesh(put(new THREE.BoxGeometry(5, 29, 5), 0, 14.5, 15));
        const v = (x, y, z) => new THREE.Vector3(x, y, z);
        drone = {mesh: new THREE.Object3D(), flying: true, altitude: 10};
        drone.mesh.position.set(-25, 10, 0);
    `);
    assert.equal(run('getSafeAltitudeAt(0, 0, 10)'), 1.4);
    assert.ok(Math.abs(run('getSafeAltitudeAt(0, 0, 50)') - 36.4) < 1e-6);
    assert.equal(run('isClearFlightPath(v(-25,10,0), v(25,10,0))'), true);
    assert.equal(run('setDroneFlightPosition(25,10,0)'), true);
    assert.equal(run('isClearFlightPath(v(-25,10,15), v(25,10,15))'), false);
    assert.equal(run('isClearFlightPath(v(-25,32,0), v(25,32,0))'), false);
    assert.equal(run('isClearFlightPath(v(0,10,0), v(0,50,0))'), false);
    assert.equal(run('isClearFlightPath(v(0,50,0), v(0,10,0))'), false);
    assert.equal(run('isClearFlightPath(v(-25,10,0), v(-10,0,0))'), false);
    run(`
        const visual = put(new THREE.BoxGeometry(5, 20, 5), 0, 10, -15);
        visual.userData.noCollision = true;
        registerCollisionMesh(visual);
    `);
    assert.equal(run('isClearFlightPath(v(-25,10,-15), v(25,10,-15))'), true);
});

test('campo: return exits the hangar horizontally and all legs are clear', () => {
    const run = campoCollisionFixture();
    assert.equal(run(`
        const interior = new THREE.Vector3(115, 10, 100);
        const home = new THREE.Vector3(0, 10, 0);
        const path = getReturnPath(interior);
        path.length >= 2 && path[0].y === interior.y &&
            path[path.length - 1].equals(home) &&
            path.every((point, index) => isClearFlightPath(index ? path[index-1] : interior, point))
    `), true);
});

test('campo: tiny movements cannot cross the tower wall', () => {
    const run = campoCollisionFixture();
    run('const wallPoint = x => new THREE.Vector3(x, 15, 15);');
    assert.equal(run('hitsScenery(wallPoint(-131.005), wallPoint(-130.995))'), true);
    assert.equal(run('hitsScenery(wallPoint(-131.1), wallPoint(-130.999))'), true);
    assert.equal(run('hitsScenery(wallPoint(-131), wallPoint(-130.995))'), true);
    assert.equal(run('hitsScenery(wallPoint(-131), wallPoint(-131.005))'), false);
    assert.equal(run('hitsScenery(wallPoint(-131.005), wallPoint(-131.002))'), false);
    assert.equal(run('hitsScenery(wallPoint(-131.005), wallPoint(-131.005))'), false);
});

test('campo: the 101-step route beneath the tree stays clear at altitude 10', () => {
    const { model: tree } = loadScenery({ model: 'albero.obj', material: 'albero.mtl' });
    tree.position.set(50, 4, -50);
    tree.scale.setScalar(4);
    tree.updateMatrixWorld(true);
    const run = campoCollisionFixture({ tree });
    run('collectCollisionMeshes(tree);');
    assert.equal(run(`
        isClearFlightPath(new THREE.Vector3(77, 10, 0), new THREE.Vector3(77, 10, -101))
    `), true);
});

function campoCollisionFixture(extra = {}) {
    const { model } = loadScenery({ model: 'details-campo.obj', material: 'scenery.mtl' });
    const ctx = vm.createContext({ THREE, model, console, localStorage: { getItem: () => null }, window: {}, ...extra });
    vm.runInContext(fs.readFileSync(path.join(root, 'js', 'drone-commands.js'), 'utf8'), ctx);
    vm.runInContext(`
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000));
        ground.rotation.x = -Math.PI / 2;
        registerGroundMesh(ground);
        registerCollisionMesh(ground);
        collectCollisionMeshes(model);
    `, ctx);
    return script => vm.runInContext(script, ctx);
}
