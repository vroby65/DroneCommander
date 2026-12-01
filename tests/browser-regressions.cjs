const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const chromePath = process.env.CHROME_PATH ?? (process.platform === 'win32'
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'chromium');
let server, browser, profile, sessionId, url;
let nextId = 0;
const pending = new Map();
const requests = new Set();
const dialogs = [];

function send(method, params = {}) {
    const id = ++nextId;
    const reply = Promise.withResolvers();
    pending.set(id, reply);
    browser.stdio[3].write(JSON.stringify({ id, sessionId, method, params }) + '\0');
    return reply.promise;
}

async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, userGesture: true
    });
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
}

async function waitFor(expression, timeout = 30000) {
    const end = Date.now() + timeout;
    do {
        if (await evaluate(expression).catch(() => false)) return;
        await delay(60);
    } while (Date.now() < end);
    assert.fail('Timed out waiting for ' + expression);
}

function serveCheckout() {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
        '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
        '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
    return createServer((req, res) => {
        const prefix = '/DroneCommander/';
        const pathname = new URL(req.url, 'http://localhost').pathname;
        const name = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname;
        const file = path.resolve(root, name || 'index.html');
        if (!file.startsWith(root + path.sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
        res.end(readFileSync(file));
    });
}

before(async () => {
    url = process.env.DRONECOMMANDER_URL;
    if (!url) {
        server = serveCheckout();
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        url = 'http://127.0.0.1:' + server.address().port + '/DroneCommander/';
    }
    profile = mkdtempSync(path.join(tmpdir(), 'dronecommander-test-'));
    browser = spawn(chromePath, ['--headless=new', '--remote-debugging-pipe', '--no-first-run',
        '--user-data-dir=' + profile, 'about:blank'], {
        stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true
    });
    let buffer = '';
    const rejectPending = error => {
        for (const reply of pending.values()) reply.reject(error);
        pending.clear();
    };
    browser.on('error', rejectPending);
    browser.on('exit', () => rejectPending(new Error('Chrome exited')));
    browser.stdio[4].setEncoding('utf8').on('data', chunk => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\0')) !== -1) {
            const message = JSON.parse(buffer.slice(0, end));
            buffer = buffer.slice(end + 1);
            if (message.method === 'Network.requestWillBeSent') requests.add(message.params.request.url);
            if (message.method === 'Page.javascriptDialogOpening') {
                dialogs.push(message.params.message);
                void send('Page.handleJavaScriptDialog', { accept: true }).catch(rejectPending);
            }
            const reply = pending.get(message.id);
            if (!reply) continue;
            pending.delete(message.id);
            if (message.error) reply.reject(new Error(message.error.message));
            else reply.resolve(message.result);
        }
    });

    const { targetInfos } = await send('Target.getTargets');
    const { targetId } = targetInfos.find(target => target.type === 'page');
    ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
    await send('Page.enable');
    await send('Network.enable');
    await send('Page.navigate', { url });
    await waitFor('window.droneCommanderFlight?.getState().ready');
}, { timeout: 45000 });

after(async () => {
    if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
        const exited = new Promise(resolve => browser.once('exit', resolve));
        sessionId = undefined;
        void send('Browser.close').catch(() => {});
        const forceExit = setTimeout(() => browser.kill(), 5000);
        await exited;
        clearTimeout(forceExit);
    }
    if (server) server.close();
    if (profile) {
        const resolved = realpathSync(profile);
        const parent = realpathSync(tmpdir());
        assert.equal(path.dirname(resolved), parent);
        assert.ok(path.basename(resolved).startsWith('dronecommander-test-'));
        rmSync(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
});

async function setMode(mode) {
    await evaluate("flightModeSelect.value = " + JSON.stringify(mode) +
        "; flightModeSelect.dispatchEvent(new Event('change'))");
}

async function runPython(source) {
    await setMode('python');
    await waitFor('!pythonRun.disabled');
    await evaluate('pythonSource.value = ' + JSON.stringify(source) + '; pythonRun.click()');
}

async function chooseActivity(kind) {
    await waitFor('Array.from(activityChoice.options).some(o => o.value === ' + JSON.stringify(kind) + ')');
    await evaluate('activityChoice.value = ' + JSON.stringify(kind) +
        "; activityChoice.dispatchEvent(new Event('change'))");
}

async function visitScenario(file) {
    await setMode('flight');
    await evaluate('scenarioSelect.value = ' + JSON.stringify(file) +
        "; scenarioSelect.dispatchEvent(new Event('change'))");
    await waitFor('getFlightState().ready && getFlightState().scenario === ' + JSON.stringify(file));
}

test('Blockly loads media from the application without an external demo host', async () => {
    await setMode('blockly');
    const media = await evaluate('new URL(workspace.options.pathToMedia, location.href).href');
    assert.equal(media, new URL('libs/blockly-media/', url).href);
    const sprite = await evaluate("fetch(workspace.options.pathToMedia + 'sprites.png').then(r => [r.ok, r.headers.get('content-type')])");
    assert.deepEqual(sprite, [true, 'image/png']);
    assert.ok([...requests].some(request => request.startsWith(media) && request.endsWith('.mp3')));
    assert.ok(![...requests].some(request => request.includes('blockly-demo.appspot.com')));
});

test('Tropical Island starters and worked routes land on the marked dock and crate', { timeout: 100000 }, async () => {
    await setMode('flight');
    await chooseActivity('dock');
    await waitFor('!dockLesson.hidden && !dockAction.disabled');
    assert.equal(await evaluate('dockAction.textContent'), 'Start lesson');
    await evaluate('hideDockGuide.click()');
    assert.ok(await evaluate('dockLesson.hidden && !showDockGuide.hidden'));
    await evaluate('showDockGuide.click(); dockAction.click()');
    try {
        await waitFor('getFlightState().ready && scenarioSelect.value === "isola.json" && dockAction.textContent === "Take off"');
        assert.equal(await evaluate('dockHint.open'), false);
        await evaluate('dockAction.click()');
        await waitFor('getFlightState().phase === "flying" && dockObjective.textContent === "Find the four white corners"');
        await evaluate('manualLand.click()');
        await waitFor('dockObjective.textContent === "Try another approach"');
        for (const mode of ['blockly', 'python']) {
            await setMode(mode);
            await evaluate('dockStarter.click()');
            if (mode === 'blockly') {
                assert.deepEqual(await evaluate('workspace.getAllBlocks(false).map(b => b.type).sort()'),
                    ['land', 'start_block', 'take_off']);
                await evaluate("fetch('examples/island-dock.xml').then(r => r.text()).then(s => loadWorkspaceFromXmlText(s))");
            } else {
                const starter = await evaluate('pythonSource.value');
                assert.match(starter, /drone\.connect\(\)[\s\S]*drone\.takeoff\(\)[\s\S]*drone\.land\(\)[\s\S]*drone\.end\(\)/);
                assert.doesNotMatch(starter, /move_forward/);
                await evaluate("fetch('examples/island-dock.py').then(r => r.text()).then(s => { pythonSource.value = s; pythonSource.dispatchEvent(new Event('input')); })");
            }
            for (const crate of [false, true]) {
                if (crate && mode === 'blockly') {
                    await evaluate("workspace.getAllBlocks(false).find(b => b.type === 'math_number' && +b.getFieldValue('NUM') === 84).setFieldValue('98', 'NUM')");
                } else if (crate) {
                    await evaluate("pythonSource.value = pythonSource.value.replace('forward_cm = 210', 'forward_cm = 245'); pythonSource.dispatchEvent(new Event('input'))");
                }
                await evaluate(mode === 'blockly' ? 'document.getElementById("runBtn").click()' : 'pythonRun.click()');
                await waitFor('drone.flying');
                await waitFor('!drone.flying && !run && !activePythonSession && !collisionEmergencyActive');
                const [x, z, feet, floor] = await evaluate(`(() => {
                    const {x, z} = drone.mesh.position;
                    return [x, z, new THREE.Box3().setFromObject(drone.mesh).min.y, getSurfaceHeightAt(x,z)];
                })()`);
                if (!crate) assert.match(await evaluate('dockObjective.textContent'), /reached the dock/);
                assert.ok(Math.abs(x - (crate ? 98 : 84)) < .1 && Math.abs(z - 124) < .1,
                    mode + ' touchdown at ' + [x, z]);
                assert.ok(Math.abs(floor - (crate ? 10 : 4.6)) < .05, 'intended supporting surface');
                assert.ok(Math.abs(feet - floor) < .05, 'feet touch the surface');
                assert.ok(await evaluate('SimulatedCamera.capture("forward").pixels.byteLength > 0'));
                assert.ok(await evaluate(`(async () => {
                    const y = drone.altitude;
                    await drone.takeOff();
                    const lifted = drone.altitude > y + 1;
                    await drone.land();
                    return lifted;
                })()`), 'take off again from the perch');
            }
        }
    } finally {
        await evaluate("scenarioSelect.value = 'campo.json'; scenarioSelect.dispatchEvent(new Event('change'))");
        await waitFor('getFlightState().ready && getFlightState().scenario === "campo.json" && dockLesson.hidden');
    }
});

test('Flight Field guide recognizes a real gate pass and opens the flight as blocks', { timeout: 60000 }, async () => {
    await visitScenario('campo.json');
    await waitFor('dockAction.textContent === "Record my flight" && !dockAction.disabled');
    await evaluate('dockAction.click(); dockAction.click()');
    await waitFor('getFlightState().phase === "flying"');
    await evaluate('drone.moveToInternal(-65, 14, -15, undefined, false)');
    assert.equal(await evaluate('dockLesson.dataset.objective'), 'gate');
    await evaluate('drone.moveToInternal(-65, 14, -47, undefined, false)');
    await waitFor('dockLesson.dataset.objective === "passed"');
    await evaluate('dockAction.click()');
    await waitFor('dockAction.textContent === "Open as blocks"');
    await evaluate('dockAction.click()');
    await waitFor('getFlightState().mode === "blockly" && !routeComparison.hidden');
    assert.ok(await evaluate('workspace.getAllBlocks(false).some(b => b.type === "move_by")'));
});

test('Mystery Photo supports handover, comparison, role swap, timed retry and recording', { timeout: 70000 }, async () => {
    await send('Page.bringToFront');
    await visitScenario('citta.json');
    await waitFor('dockAction.textContent === "Start game" && !dockAction.disabled');
    const view = await evaluate('flightCamera');
    await evaluate('dockAction.click(); manualTakeoff.click()');
    await waitFor('getFlightState().phase === "flying"');
    await evaluate('dockAction.click()');
    assert.deepEqual(await evaluate('[photoRound.open, flightCamera, clueFigure.querySelector("canvas")?.width, dockFeedback.textContent, dockLesson.dataset.objective]'),
        [true, 'fpv', 640, '', 'maker']);
    await evaluate('roundSecondary.click(); dockAction.click(); roundPrimary.click()');
    await waitFor('photoRound.open && roundHeading.textContent === "Pass the controls" && getFlightState().phase === "grounded"');
    assert.ok(await evaluate('timeOption.hidden && getFlightState().x === 0 && getFlightState().z === 0'));
    await evaluate('roundPrimary.click(); sceneExtra.click()');
    assert.ok(await evaluate('!photoRound.open && !pinnedClue.hidden && pinnedClue.querySelector("canvas") && !manualTakeoff.disabled'));
    await evaluate('manualTakeoff.click()');
    await waitFor('getFlightState().phase === "flying"');
    await evaluate('setDroneFlightPosition(0, -5, 0)');
    await waitFor('getFlightState().collided && getFlightState().phase === "grounded" && !dockAction.disabled');
    assert.ok(await evaluate('!pinnedClue.hidden && dockLesson.dataset.objective === "search"'));
    await evaluate('dockAction.click()');
    assert.ok(await evaluate(`clueFigure.querySelector("canvas").toDataURL() !== matchFigure.querySelector("canvas").toDataURL()`));
    await evaluate('roundSecondary.click()');
    assert.equal(await evaluate('dockLesson.dataset.objective'), 'search');
    await evaluate('dockAction.click(); roundPrimary.click()');
    assert.equal(await evaluate('roundHeading.textContent'), 'You found the viewpoint!');
    await evaluate('roundPrimary.click(); dockAction.click(); roundPrimary.click()');
    assert.ok(await evaluate('photoRound.open && !timeOption.hidden && !timeSearch.checked'));
    await evaluate('timeSearch.checked = true; recordSearch.checked = true; roundPrimary.click()');
    assert.deepEqual(await evaluate('[document.hasFocus(), document.hidden, timeSearch.checked, searchTime.hidden, dockLesson.dataset.objective, photoRound.open]'),
        [true, false, true, false, 'search', false]);
    await waitFor('!searchTime.hidden && searchTime.textContent === "0:01"');
    await evaluate('window.dispatchEvent(new Event("blur"))');
    const paused = await evaluate('searchTime.textContent');
    await delay(1200);
    assert.equal(await evaluate('searchTime.textContent'), paused);
    await evaluate('window.dispatchEvent(new Event("focus")); manualReset.click()');
    await waitFor('photoRound.open && roundHeading.textContent === "Pass the controls"');
    await evaluate('roundPrimary.click(); manualTakeoff.click()');
    await waitFor('getFlightState().phase === "flying" && routeRecorder.hasAttribute("data-recording")');
    await evaluate('drone.moveToInternal(-15, 14, 0, undefined, false)');
    await evaluate('dockAction.click(); roundPrimary.click()');
    assert.match(await evaluate('roundInstruction.textContent'), /Search time · \d+:\d\d/);
    await evaluate('roundSecondary.click(); dockAction.click()');
    await waitFor('dockAction.textContent === "Open as blocks"');
    await evaluate('dockAction.click()');
    await waitFor('getFlightState().mode === "blockly" && !routeComparison.hidden');
    assert.equal(await evaluate('flightCamera'), view);
    assert.ok(await evaluate('!photoRound.open && !photoRound.querySelector("canvas")'));
});

test('Metropolis inspection supports retaking the picture and switching to Mystery Photo', async () => {
    await visitScenario('metropoli.json');
    await waitFor('dockObjective.textContent === "Find the orange-and-blue sculpture" && !dockAction.disabled');
    await evaluate('dockAction.click(); manualTakeoff.click()');
    await waitFor('getFlightState().phase === "flying"');
    await evaluate('drone.moveToInternal(-15, 14, 0, undefined, false)');
    const originalProfile = await evaluate('graphicsSelect.value');
    for (const profile of ['performance', 'balanced', 'quality']) {
        await evaluate('graphicsSelect.value = ' + JSON.stringify(profile) +
            '; graphicsSelect.dispatchEvent(new Event("change")); dockAction.click()');
        assert.equal(await evaluate('roundHeading.textContent'), 'Inspect your picture');
        assert.equal(await evaluate('roundInstruction.textContent'), 'Can you see both the sculpture and the wooden roof in your photo?');
        assert.ok(await evaluate(`(() => {
            const canvas = clueFigure.querySelector('canvas');
            const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            return new Set(new Uint32Array(rgba.buffer)).size > 10;
        })()`), 'the onboard picture contains scenery at ' + profile);
        await evaluate('roundSecondary.click()');
    }
    await evaluate('graphicsSelect.value = ' + JSON.stringify(originalProfile) +
        '; graphicsSelect.dispatchEvent(new Event("change")); dockAction.click(); roundPrimary.click()');
    assert.equal(await evaluate('dockLesson.dataset.objective'), 'inspected');
    await evaluate('dockAction.click()');
    await waitFor('dockAction.textContent === "Open as blocks"');
    await evaluate('dockAction.click()');
    await waitFor('getFlightState().mode === "blockly" && !routeComparison.hidden');
    await setMode('flight');
    await chooseActivity('photo');
    await evaluate('dockAction.click(); dockAction.click()');
    assert.ok(await evaluate('photoRound.open'));
    await visitScenario('isola.json');
    assert.ok(await evaluate('!photoRound.open && !photoRound.querySelector("canvas") && activityChoice.value === "dock"'));
    await chooseActivity('photo');
    assert.equal(await evaluate('dockAction.textContent'), 'Start game');
    await visitScenario('campo.json');
});

test('a Free Flight recording survives reload and runs in both editors', { timeout: 60000 }, async () => {
    await setMode('flight');
    await waitFor('!recordRoute.disabled');
    await evaluate('routeRecorder.open = true; recordRoute.click(); manualTakeoff.click()');
    await waitFor('getFlightState().phase === "flying"');
    await evaluate('document.body.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp", bubbles: true }))');
    await waitFor('getFlightState().x < -.35');
    await evaluate('document.body.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp", bubbles: true })); manualLand.click()');
    await waitFor('!routeBlocks.hidden && routeRecorder.open');
    const originalX = await evaluate('getFlightState().x');
    const originalPage = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await waitFor('performance.timeOrigin !== ' + originalPage + ' && window.droneCommanderFlight?.getState().ready && !routeBlocks.hidden');
    await evaluate('routeRecorder.open = true; routeBlocks.click()');
    await waitFor('getFlightState().mode === "blockly" && !routeComparison.hidden');
    assert.match(await evaluate('getWorkspaceXmlText()'), /type="walk"/);
    await evaluate('document.getElementById("runBtn").click()');
    await waitFor('!run && !drone.flying && getFlightState().x < -.2');
    assert.ok(Math.abs(await evaluate('getFlightState().x') - originalX) < .03);
    await setMode('flight');
    await evaluate('routeRecorder.open = true; routePython.click()');
    await waitFor('getFlightState().mode === "python" && !pythonRun.disabled');
    assert.match(await evaluate('pythonSource.value'), /drone\.move_forward\(/);
    await evaluate('pythonRun.click()');
    await waitFor('pythonStatus.textContent === "Script complete."');
    assert.ok(Math.abs(await evaluate('getFlightState().x') - originalX) < .03);
    await evaluate(String.raw`pythonSource.value = pythonSource.value.replace(/move_forward\(\d+\)/, 'move_forward(20)');
        pythonSource.dispatchEvent(new Event('input')); pythonRun.click()`);
    await waitFor('pythonStatus.textContent === "Script complete."');
    assert.ok(Math.abs(await evaluate('getFlightState().x') + .2) < .01);
    await setMode('flight');
    await evaluate('recordRoute.click(); manualReset.click()');
    await waitFor('!routeBlocks.hidden && !routeRecorder.hasAttribute("data-recording")');
});

test('speed telemetry follows manual takeoff, landing and a queued Python move after RC', async () => {
    await setMode('flight');
    const speeds = await evaluate(`(async () => {
        const observed = { 'taking-off': 0, landing: 0, move: 0 };
        let moving = false;
        function sample({ detail }) {
            if (!moving && detail.mode !== 'flight') return;
            const phase = moving ? 'move' : detail.phase;
            if (Object.hasOwn(observed, phase)) observed[phase] = Math.max(observed[phase], detail.speed);
        }
        window.addEventListener('dronecommander:flightframe', sample);
        try {
            await changeFlightHeight(true);
            await changeFlightHeight(false);
            droneCommanderFlight.setMode('python');
            const session = droneCommanderFlight.startPython();
            await session.command('takeoff');
            await session.command('rc', 0, 0, 0, 0, .25);
            moving = true;
            await session.command('move', 0, 0, .5);
            moving = false;
            await session.command('land');
            session.finish();
            return observed;
        } finally {
            window.removeEventListener('dronecommander:flightframe', sample);
        }
    })()`);
    for (const [phase, speed] of Object.entries(speeds)) assert.ok(speed > .05, phase + ' measured ' + speed);
});

test('losing window focus during Python radio control cancels the run and resets the drone', async () => {
    const script = [
        'from djitellopy import Tello', 'drone = Tello()', 'drone.connect()', 'drone.takeoff()',
        'for n in range(16):', '    drone.send_rc_control(0, 30, 0, 0)', 'print("route completed")'
    ].join('\n');
    await runPython(script);
    await waitFor('pythonControls?.forward > 0');
    await evaluate("window.dispatchEvent(new Event('blur'))");
    try {
        assert.equal(await evaluate('pythonStatus.textContent'),
            'Script interrupted because the window lost focus. Aircraft reset.');
        assert.equal(await evaluate('getFlightState().phase'), 'grounded');
        assert.deepEqual(await evaluate('[getFlightState().x, getFlightState().z]'), [0, 0]);
        assert.equal(await evaluate('activePythonSession'), null);
        assert.equal(await evaluate('pythonSource.readOnly'), false);
        assert.equal(await evaluate('pythonOutput.textContent'), '');
    } finally {
        await evaluate("window.dispatchEvent(new Event('focus')); if (!pythonStop.disabled) pythonStop.click()");
    }
});

test('Python Lab runs a branch using Boolean-number equality', async () => {
    await runPython('if True == 1 and False == 0 and True != "1":\n    print("equal")');
    await waitFor('!pythonRun.disabled');
    assert.equal(await evaluate('pythonStatus.textContent'), 'Script complete.');
    assert.equal(await evaluate('pythonOutput.textContent.trim()'), 'equal');
});

test('malformed XML selected through Load preserves the Blockly program and its autosave', async () => {
    await setMode('blockly');
    await evaluate("fetch('examples/academy-takeoff.xml').then(r => r.text()).then(x => loadWorkspaceFromXmlText(x))");
    const saved = await evaluate('localStorage.getItem(autosaveWorkspaceKey)');
    const workspace = await evaluate('getWorkspaceXmlText()');
    const filename = await evaluate('programName');
    await evaluate(`(() => {
        const files = new DataTransfer();
        files.items.add(new File(['<xml><'], 'malformed.xml', { type: 'text/xml' }));
        fileInput.files = files.files;
        fileInput.dispatchEvent(new Event('change'));
    })()`);
    await waitFor('!fileInput.value');
    assert.equal(await evaluate('getWorkspaceXmlText()'), workspace);
    assert.equal(await evaluate('localStorage.getItem(autosaveWorkspaceKey)'), saved);
    assert.equal(await evaluate('programName'), filename);
    assert.equal(dialogs.at(-1), 'Could not open this Blockly program.');
});

test('Blockly synchronous math helpers produce Boolean values in a flight program', async () => {
    await setMode('blockly');
    const xml = '<xml><variables><variable id="answer">answer</variable></variables>' +
        '<block type="variables_set"><field name="VAR" id="answer">answer</field><value name="VALUE">' +
        '<block type="math_number_property"><field name="PROPERTY">PRIME</field><value name="NUMBER_TO_CHECK">' +
        '<shadow type="math_number"><field name="NUM">4</field></shadow></value></block></value></block></xml>';
    assert.equal(await evaluate('loadWorkspaceFromXmlText(' + JSON.stringify(xml) + ')'), true);
    await waitFor('!runBtn.disabled');
    await evaluate('runBtn.click()');
    await waitFor('!run');
    assert.match(await evaluate('variableValues.textContent'), /answer\s*=\s*(false|False)/);
});

test('loaded Three.js resource counts stay stable over repeated scenario switches', { timeout: 120000 }, async () => {
    await setMode('flight');
    async function roundTrip() {
        for (const file of ['citta', 'metropoli', 'isola', 'campo']) {
            await evaluate("scenarioSelect.value = '" + file + ".json'; scenarioSelect.dispatchEvent(new Event('change'))");
            await waitFor('getFlightState().ready && activeScenarioFile === "' + file + '.json"');
            await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        }
        return evaluate('renderer.info.memory');
    }
    const first = await roundTrip();
    const second = await roundTrip();
    assert.ok(second.geometries <= first.geometries + 2, JSON.stringify({ first, second }));
    assert.ok(second.textures <= first.textures + 2, JSON.stringify({ first, second }));
});

test('the Urban Course uses a house model with one chimney and a repaired roof', async () => {
    const houses = await evaluate(`(async () => {
        const { objects } = await fetch('backgrounds/citta.json').then(response => response.json());
        const files = new Set(objects.filter(item => item.model.startsWith('little_house_')).map(item => item.model));
        return Promise.all([...files].map(async file => {
            const obj = await fetch('models/' + file).then(response => response.text());
            const house = new THREE.OBJLoader().parse(obj);
            house.updateMatrixWorld(true);
            return [-0.37, 0.37].map(x => new THREE.Raycaster(
                new THREE.Vector3(x, 5, 0.24), new THREE.Vector3(0, -1, 0)
            ).intersectObject(house, true)[0]?.point.y);
        }));
    })()`);
    assert.ok(houses.length > 0);
    for (const [left, right] of houses) {
        assert.ok(left > 0.95, 'the left chimney remains');
        assert.ok(Math.abs(right - 0.61) < 0.05, 'the former chimney site is sloped roof');
    }
});

test('English and Italian switch controls, lessons, Blockly accessibility labels, Python, and help', async () => {
    assert.deepEqual(await evaluate('[...languageSelect.options].map(option => option.value)'), ['en', 'it']);
    await evaluate("languageSelect.value = 'it'; languageSelect.dispatchEvent(new Event('change'))");
    await waitFor("document.documentElement.lang === 'it' && getFlightState().ready");
    assert.equal(await evaluate("flightModeSelect.querySelector('[value=flight]').textContent.trim()"), 'Volo libero');
    await setMode('flight');
    assert.equal(await evaluate("document.querySelector('#flightControlSettings summary').textContent"), 'Comandi');
    assert.equal(await evaluate('manualTakeoff.textContent.trim()'), 'Decolla');
    await waitFor("manualTelemetry.textContent.includes('A terra')");
    await setMode('academy');
    assert.match(await evaluate('academyPanel.innerText'), /Decollo e atterraggio/);
    await setMode('blockly');
    assert.equal(await evaluate("runBtn.getAttribute('aria-label')"), 'Esegui il programma Blockly');
    const italianHelp = await evaluate(`(() => {
        const open = window.open;
        let helpPage;
        window.open = path => { helpPage = path; };
        try { helpBtn.click(); }
        finally { window.open = open; }
        return helpPage;
    })()`);
    assert.equal(italianHelp, 'doc/help-it.html');
    assert.equal(await evaluate('fetch(' + JSON.stringify(italianHelp) + ').then(response => response.ok)'), true);
    await runPython('print("ok")');
    await waitFor('!pythonRun.disabled');
    assert.equal(await evaluate('pythonStatus.textContent'), 'Script completato.');
    await evaluate("languageSelect.value = 'en'; languageSelect.dispatchEvent(new Event('change'))");
    await waitFor("document.documentElement.lang === 'en' && getFlightState().ready");
    assert.equal(await evaluate("flightModeSelect.querySelector('[value=flight]').textContent.trim()"), 'Free Flight');
});

async function mobileViewport(width, height) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setDeviceMetricsOverride', {
        width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 2, mobile: true,
        screenOrientation: { type: width > height ? 'landscapePrimary' : 'portraitPrimary', angle: width > height ? 90 : 0 }
    });
    await waitFor('screen.width === ' + width + ' && matchMedia("(pointer: coarse)").matches');
}

async function openMobileLanguage(language) {
    const originalPage = await evaluate('performance.timeOrigin');
    await evaluate(`localStorage.setItem('selectedLanguage', ${JSON.stringify(language)});
        localStorage.setItem('droneCommanderMode', 'flight');
        localStorage.setItem('graphicsProfile', 'performance');
        localStorage.removeItem('droneCommanderControls'); location.reload()`);
    await waitFor(`performance.timeOrigin !== ${originalPage} && document.documentElement.lang === '${language}' && getFlightState().ready && !touchFlightControls.hidden`);
}

async function touchPoint(selector, id = 1) {
    const point = await evaluate(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        const box = node.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        return { x, y, reachable: node.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert.ok(point.reachable, selector + ' should receive touches');
    return { id, x: point.x, y: point.y };
}

function touch(type, touchPoints = []) {
    return send('Input.dispatchTouchEvent', { type, touchPoints });
}

async function tap(selector) {
    await touch('touchStart', [await touchPoint(selector)]);
    await touch('touchEnd');
}

for (const language of ['en', 'it']) {
    test(`mobile ${language} touch supports takeoff, two sticks, cancel, landing, and settings`, async () => {
        await mobileViewport(393, 852);
        await openMobileLanguage(language);
        await waitFor('!manualTakeoff.disabled');
        await tap('#manualTakeoff');
        await waitFor('getFlightState().phase === "flying"');
        const left = await touchPoint('.flight-touch-stick:first-child .flight-touch-stick-pad', 1);
        const right = await touchPoint('.flight-touch-stick:last-child .flight-touch-stick-pad', 2);
        await touch('touchStart', [left, right]);
        await touch('touchMove', [{ ...left, x: left.x + 25 }, { ...right, y: right.y - 25 }]);
        await waitFor('getFlightState().heading > 5 && Math.hypot(getFlightState().x, getFlightState().z) > 0.05');
        await touch('touchCancel');
        await waitFor('inputSettings.touchControls() === null && getFlightState().speed < 0.03');
        await tap('#manualLand');
        await waitFor('getFlightState().phase === "grounded"');
        await tap('#flightControlSettings summary');
        await waitFor('touchFlightControls.hidden');
        assert.equal(await evaluate("document.querySelector('.flight-touch-option span').textContent"),
            language === 'it' ? 'Mostra joystick touch' : 'Show touch sticks');
        await tap('.flight-touch-option input');
        await tap('.flight-control-footer button:last-child');
        assert.equal(await evaluate('touchFlightControls.hidden'), true);
        await tap('#flightControlSettings summary');
        await tap('.flight-touch-option input');
        await tap('.flight-control-footer button:last-child');
        await waitFor('!touchFlightControls.hidden');

        await setMode('academy');
        await tap('.academy-actions button:first-child');
        const retry = language === 'it' ? 'Ripeti lezione' : 'Retry lesson';
        await waitFor(`document.querySelector('.academy-actions button').textContent === ${JSON.stringify(retry)}`);
        await tap('#manualTakeoff');
        await waitFor('getFlightState().phase === "flying"');
        await tap('#manualLand');
        const score = language === 'it' ? 'Punteggio 100/100' : 'Score 100/100';
        await waitFor(`document.querySelector('.academy-stats').textContent.includes(${JSON.stringify(score)})`);
    });

    test(`mobile ${language} keeps the controls, HUD and sidebars usable in portrait and landscape`, async () => {
        await mobileViewport(320, 568);
        await openMobileLanguage(language);
        const overflow = [];
        for (const [width, height] of [[320, 568], [568, 320], [667, 375], [852, 393]]) {
            await mobileViewport(width, height);
            for (const mode of ['flight', 'academy']) {
                await setMode(mode);
                const layout = await evaluate(`(() => {
                    const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
                    return { headerWidth: document.querySelector('.lab-header').scrollWidth, scene: box('#webglContainer'),
                        hud: box('.flight-hud'), sticks: box('#touchFlightControls'),
                        deck: box('#flightDeck'), sidebar: box('#academyPanel') };
                })()`);
                if (layout.headerWidth > width + 1 || layout.deck.bottom > height + 1 ||
                    layout.hud.top < layout.scene.top || layout.sticks.top < layout.scene.top ||
                    layout.sticks.bottom > layout.scene.bottom ||
                    layout.hud.bottom > layout.sticks.top ||
                    (mode === 'academy' && layout.sidebar.height < 100)) {
                    overflow.push({ width, height, mode, layout });
                }
            }
        }
        assert.deepEqual(overflow, [], 'scene, flight controls and sidebar must fit without overlapping');
    });

    test(`mobile ${language} pilots can hand over a photo, pin it in flight and compare views`, async () => {
        await mobileViewport(320, 568);
        await openMobileLanguage(language);
        await visitScenario('citta.json');
        assert.equal(await evaluate('dockObjective.textContent'), language === 'it' ? 'Foto misteriosa' : 'Mystery Photo');
        await tap('#dockAction');
        await tap('#dockAction');
        await tap('#roundPrimary');
        await tap('#roundPrimary');
        await tap('#sceneExtra');
        await touchPoint('.flight-touch-stick:last-child .flight-touch-stick-pad');
        assert.ok(await evaluate('!pinnedClue.hidden && !photoRound.open'));
        await mobileViewport(568, 320);
        await touchPoint('.flight-touch-stick:last-child .flight-touch-stick-pad');
        await tap('#dockAction');
        assert.ok(await evaluate('photoRound.open && !clueFigure.hidden && !matchFigure.hidden'));
        await tap('#roundPrimary');
        assert.equal(await evaluate('roundHeading.textContent'),
            language === 'it' ? 'Hai trovato il punto di osservazione!' : 'You found the viewpoint!');
        await tap('#roundSecondary');
        assert.ok(await evaluate('!pinnedClue.querySelector("canvas") && !photoRound.querySelector("canvas") && !photoRound.open'));
        await visitScenario('campo.json');
    });

    test(`mobile ${language} pilots can start the dock guide, fly and reopen a hint`, async () => {
        await mobileViewport(320, 568);
        await openMobileLanguage(language);
        await visitScenario('campo.json');
        await chooseActivity('dock');
        await waitFor('!dockAction.disabled');
        assert.equal(await evaluate('dockAction.textContent'), language === 'it' ? 'Inizia lezione' : 'Start lesson');
        await tap('#dockAction');
        await waitFor('dockLesson.dataset.objective === "launch" && !dockAction.disabled');
        await tap('#dockAction');
        await waitFor('dockLesson.dataset.objective === "approach" && getFlightState().phase === "flying"');
        await mobileViewport(568, 320);
        await touchPoint('.flight-touch-stick:last-child .flight-touch-stick-pad');
        await tap('#hideDockGuide');
        await tap('#showDockGuide');
        await tap('#dockHint summary');
        assert.ok(await evaluate('dockHint.open && getFlightState().flying'));
        await tap('#dockHint summary');
        await tap('#manualLand');
        await waitFor('dockLesson.dataset.objective === "missed"');
        await evaluate("scenarioSelect.value = 'campo.json'; scenarioSelect.dispatchEvent(new Event('change'))");
        await waitFor('getFlightState().ready');
    });

    test(`mobile ${language} keeps Blockly and Python usable on a small phone`, async () => {
        await mobileViewport(320, 568);
        await openMobileLanguage(language);
        for (const [width, height] of [[320, 568], [667, 375]]) {
            await mobileViewport(width, height);
            await setMode('blockly');
            const room = await evaluate(`blocklyDiv.clientWidth - document.querySelector('.blocklyToolboxDiv').offsetWidth`);
            assert.ok(room >= 120, `Blockly workspace width after toolbox at ${width}×${height}: ${room}px`);
            assert.ok(await evaluate('webglContainer.clientHeight >= 70'));
            await touchPoint('#runBtn');
            await touchPoint('#stopBtn');
            await setMode('python');
            assert.equal(await evaluate('webglContainer.clientHeight'), await evaluate('rightPanel.clientHeight'));
            await touchPoint('#flightCamera');
            await touchPoint('#pythonStop');
            await evaluate("pythonSource.scrollIntoView({ block: 'start' }); pythonSource.value = 'print(\"mobile\")'");
            await touchPoint('#pythonSource');
            await tap('#pythonRun');
            await waitFor("!pythonRun.disabled && pythonOutput.textContent.trim() === 'mobile'");
        }
    });
}

test('mobile rotation releases a held flight stick and allows a new touch in landscape', async () => {
    await mobileViewport(393, 852);
    await openMobileLanguage('en');
    await tap('#manualTakeoff');
    await waitFor('getFlightState().phase === "flying"');
    const selector = '.flight-touch-stick:last-child .flight-touch-stick-pad';
    const right = await touchPoint(selector);
    await touch('touchStart', [right]);
    await touch('touchMove', [{ ...right, y: right.y - 25 }]);
    await waitFor('getFlightState().speed > 0.15');
    try {
        await mobileViewport(852, 393);
        await waitFor('inputSettings.touchControls() === null && getFlightState().speed < 0.03', 2500);
    } finally {
        await touch('touchCancel');
    }
    const landscape = await touchPoint(selector);
    await touch('touchStart', [landscape]);
    await touch('touchMove', [{ ...landscape, y: landscape.y - 25 }]);
    await waitFor('getFlightState().speed > 0.15');
    await touch('touchEnd');
    await tap('#manualLand');
    await waitFor('getFlightState().phase === "grounded"');
});
