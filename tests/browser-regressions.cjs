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
        rmSync(resolved, { recursive: true, force: true, maxRetries: 3 });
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

test('Blockly loads media from the application without an external demo host', async () => {
    await setMode('blockly');
    const media = await evaluate('new URL(workspace.options.pathToMedia, location.href).href');
    assert.equal(media, new URL('libs/blockly-media/', url).href);
    const sprite = await evaluate("fetch(workspace.options.pathToMedia + 'sprites.png').then(r => [r.ok, r.headers.get('content-type')])");
    assert.deepEqual(sprite, [true, 'image/png']);
    assert.ok([...requests].some(request => request.startsWith(media) && request.endsWith('.mp3')));
    assert.ok(![...requests].some(request => request.includes('blockly-demo.appspot.com')));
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
