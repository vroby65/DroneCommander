const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function setup({ sharedFileRequests = false } = {}) {
    const context = vm.createContext({
        console: { warn() {}, error() {} },
        fetch: async url => ({
            ok: true,
            json: async () => ({
                groundTexture: url.split('/').pop() + '.png',
                objects: [{ model: 'test.obj', material: 'test.mtl' }]
            })
        }),
        localStorage: { getItem: () => null },
        sharedFileRequests
    });
    const run = command => vm.runInContext(command, context);
    run(fs.readFileSync(path.join(root, 'libs', 'three.min.js'), 'utf8'));
    run(fs.readFileSync(path.join(root, 'js', 'drone-commands.js'), 'utf8'));
    run(`
        scene = new THREE.Scene();
        drone = {};
        const requests = [];
        class TestLoader extends THREE.Loader {
            setMaterials(materials) { this.materials = materials; return this; }
            load(url, onLoad, onProgress, onError) {
                // r124 only reports a shared FileLoader request to its first manager.
                const track = !sharedFileRequests || url.startsWith('textures/');
                if (track) this.manager.itemStart(url);
                requests.push({
                    url,
                    resolve: value => { onLoad(value); if (track) this.manager.itemEnd(url); },
                    reject: () => { onError(new Error(url)); if (track) this.manager.itemEnd(url); }
                });
            }
        }
        THREE.TextureLoader = THREE.MTLLoader = THREE.OBJLoader = TestLoader;
        const counts = {};
        function watch(resource, name) {
            counts[name] = 0;
            resource.addEventListener('dispose', () => counts[name]++);
            return resource;
        }
        const texture = watch(new THREE.Texture(), 'materialTexture');
        const material = watch(new THREE.MeshPhongMaterial({
            map: texture, bumpMap: texture
        }), 'material');
        const geometry = watch(new THREE.BoxBufferGeometry(), 'geometry');
        const model = new THREE.Group();
        model.add(new THREE.Mesh(geometry, [material]));
        model.add(new THREE.Mesh(geometry, material));
        const creator = { materials: { material }, preload() {} };
        const terrainTexture = watch(new THREE.Texture(), 'terrain');
        const platformTexture = watch(new THREE.Texture(), 'platform');
        const platform = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({
            map: platformTexture
        }));
        platform.userData.type = 'keep';
        scene.add(platform);
        function request(url) {
            const index = requests.findIndex(request => request.url.split('/').pop() === url);
            if (index < 0) throw new Error('Missing request: ' + url);
            return requests.splice(index, 1)[0];
        }
    `);
    return {
        run,
        async load(name) {
            run(`loadScenario(${JSON.stringify(name)})`);
            await new Promise(resolve => setImmediate(resolve));
        }
    };
}

test('switching scenarios disposes shared scenery and replaced terrain resources once', async () => {
    const { run, load } = setup();
    await load('initial.json');
    run(`
        request('test.mtl').resolve(creator);
        request('test.obj').resolve(model);
        request('initial.json.png').resolve(terrainTexture);
        const terrain = scene.children.find(child => child.userData.ground);
        watch(terrain.geometry, 'terrainGeometry');
        watch(terrain.material, 'terrainMaterial');
    `);
    assert.equal(run('scenarioReady'), true);

    await load('next.json');
    run(`
        request('test.mtl').resolve({ materials: {}, preload() {} });
        request('test.obj').resolve(new THREE.Group());
        request('next.json.png').resolve(new THREE.Texture());
    `);
    assert.equal(run('scene.children.includes(model)'), false);
    assert.equal(run('model.parent'), null);
    assert.equal(run('counts.geometry'), 1);
    assert.equal(run('counts.material'), 1);
    assert.equal(run('counts.materialTexture'), 1);
    assert.equal(run('counts.terrain'), 1);
    assert.equal(run('counts.terrainGeometry'), 1);
    assert.equal(run('counts.terrainMaterial'), 1);
    assert.equal(run('counts.platform'), 0);
});

test('an obsolete model request is disposed when it finishes after a scenario switch', async () => {
    const { run, load } = setup();
    await load('initial.json');
    run("request('test.mtl').resolve(creator)");
    await load('next.json');
    run(`
        request('test.obj').resolve(model);
        request('initial.json.png').resolve(terrainTexture);
    `);
    assert.equal(run('scene.children.includes(model)'), false);
    assert.equal(run('counts.geometry'), 1);
    assert.equal(run('counts.material'), 1);
    assert.equal(run('counts.materialTexture'), 1);
    assert.equal(run('counts.terrain'), 1);
    assert.equal(run('scenarioReady'), false);
});

test('failed model requests release their material resources', async () => {
    const { run, load } = setup();
    await load('initial.json');
    run("request('test.mtl').resolve(creator); request('test.obj').reject()");
    assert.equal(run('counts.material'), 1);
    assert.equal(run('counts.materialTexture'), 1);
});

test('scenario readiness waits for model requests shared with another loader', async () => {
    const { run, load } = setup({ sharedFileRequests: true });
    await load('initial.json');
    run("request('initial.json.png').resolve(terrainTexture)");
    assert.equal(run('scenarioReady'), false);
    run("request('test.mtl').resolve(creator); request('test.obj').resolve(model)");
    assert.equal(run('scenarioReady'), true);
});
