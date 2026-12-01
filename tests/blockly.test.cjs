const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadBlockly() {
    const elements = new Map();
    const storage = new Map();
    const errors = [];
    const getElementById = id => {
        if (!elements.has(id)) {
            const listeners = {};
            elements.set(id, {
                style: {},
                listeners,
                children: [],
                addEventListener(name, callback) { listeners[name] = callback; },
                replaceChildren() { this.children = []; },
                appendChild(child) { this.children.push(child); },
            });
        }
        return elements.get(id);
    };
    function xmlElement(nodeName, attributes = {}, childNodes = []) {
        return {
            nodeName,
            localName: nodeName,
            nodeType: 1,
            childNodes,
            children: childNodes,
            get firstChild() { return childNodes[0] || null; },
            getAttribute: key => attributes[key] ?? null,
            setAttribute(key, value) { attributes[key] = value; },
            removeAttribute(key) { delete attributes[key]; },
            hasAttribute: key => Object.hasOwn(attributes, key),
            hasChildNodes: () => childNodes.length > 0,
            appendChild(child) { childNodes.push(child); },
        };
    }
    const context = vm.createContext({
        console: { ...console, error(...args) { errors.push(args); } },
        document: {
            getElementById,
            createElement: () => ({}),
            createElementNS: (_namespace, name) => xmlElement(name),
            addEventListener() {},
            body: { dataset: { mode: 'blockly' } },
            documentElement: { classList: { toggle() {} } },
        },
        window: { addEventListener() {} },
        DroneLocale: { t: text => text },
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
        setTimeout,
        clearTimeout,
        setInterval: (...args) => setInterval(...args).unref(),
        clearInterval,
        initAudio() {},
        resetScene() {},
        cancelDroneVideoRecording() {},
        stopDroneSound() {},
        waitSeconds: async () => {},
        sleep: async () => {},
        scenarioReady: true,
        resetPracticeFlight() {},
        drone: { mesh: {}, propellerInterval: null },
    });
    for (const file of [
        'libs/blockly_compressed.min.js',
        'libs/blocks_compressed.min.js',
        'libs/Msg/en.js',
        'libs/javascript_compressed.min.js',
        'js/blockly.js',
        'js/ui.js',
    ]) {
        vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
    }
    const evaluate = source => vm.runInContext(source, context);
    evaluate('defineCustomBlocks(); workspace = new Blockly.Workspace(); Blockly.Events.disable();');
    return { context, evaluate, getElementById, storage, errors, xmlElement };
}

async function runProgram(harness) {
    const { getElementById, evaluate } = harness;
    getElementById('runBtn').listeners.click();
    for (let attempt = 0; attempt < 40 && evaluate('run'); attempt++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(evaluate('run'), false, 'program finishes');
    assert.deepEqual(harness.errors, []);
}

test('Blockly synchronous helper returns false for a composite number', async () => {
    const harness = loadBlockly();
    harness.evaluate(`
        const answer = workspace.createVariable('answer');
        const setter = workspace.newBlock('variables_set');
        setter.setFieldValue(answer.getId(), 'VAR');
        const primeTest = workspace.newBlock('math_number_property');
        primeTest.setFieldValue('PRIME', 'PROPERTY');
        const number = workspace.newBlock('math_number');
        number.setFieldValue(4, 'NUM');
        primeTest.getInput('NUMBER_TO_CHECK').connection.connect(number.outputConnection);
        setter.getInput('VALUE').connection.connect(primeTest.outputConnection);
    `);
    await runProgram(harness);
    assert.equal(harness.getElementById('variableValues').children[0].textContent, 'answer = false');
});

test('failed Blockly import preserves the current program and autosave', () => {
    const { context, evaluate, storage } = loadBlockly();
    // The browser represents malformed XML with a parsererror document.
    const parserError = { nodeName: 'parsererror', localName: 'parsererror', childNodes: [] };
    context.DOMParser = class {
        parseFromString() {
            return { documentElement: parserError, getElementsByTagName: () => [parserError] };
        }
    };
    evaluate("workspace.newBlock('take_off');");
    storage.set('droneCommander.autosaveXml', '<xml><block type="take_off"/></xml>');
    assert.equal(evaluate("loadWorkspaceFromXmlText('<xml><', false)"), false);
    assert.equal(evaluate('workspace.getAllBlocks(false).length'), 1);
    assert.equal(storage.get('droneCommander.autosaveXml'), '<xml><block type="take_off"/></xml>');
});

test('Blockly validates all imported blocks before replacing the current program', () => {
    const { context, evaluate, xmlElement } = loadBlockly();
    const validBlock = xmlElement('block', { type: 'land' });
    const invalidBlock = xmlElement('block', { type: 'unknown_block' });
    context.DOMParser = class {
        parseFromString(text) {
            const children = text.includes('unknown_block') ? [validBlock, invalidBlock] : [validBlock];
            return { documentElement: xmlElement('xml', {}, children), getElementsByTagName: () => [] };
        }
    };
    const savedId = evaluate("workspace.newBlock('take_off').id");
    assert.equal(evaluate(`loadWorkspaceFromXmlText('<xml><block type="land"/><block type="unknown_block"/></xml>', false)`), false);
    assert.equal(evaluate('workspace.getAllBlocks(false)[0].id'), savedId);
    assert.equal(evaluate(`loadWorkspaceFromXmlText('<xml><block type="land"/></xml>', false)`), true);
    assert.equal(evaluate('workspace.getAllBlocks(false).length'), 1);
    assert.equal(evaluate('workspace.getAllBlocks(false)[0].type'), 'land');
});

test('Blockly awaits flight inside a user procedure before assigning its return value', async () => {
    const harness = loadBlockly();
    let flew = false;
    harness.context.drone.takeOff = async () => {
        await new Promise(resolve => setImmediate(resolve));
        flew = true;
    };
    harness.evaluate(`
        const answer = workspace.createVariable('answer');
        const setter = workspace.newBlock('variables_set');
        setter.setFieldValue(answer.getId(), 'VAR');
        const procedure = workspace.newBlock('procedures_defreturn');
        procedure.setFieldValue('mission', 'NAME');
        const takeoff = workspace.newBlock('take_off');
        procedure.getInput('STACK').connection.connect(takeoff.previousConnection);
        const number = workspace.newBlock('math_number');
        number.setFieldValue(4, 'NUM');
        procedure.getInput('RETURN').connection.connect(number.outputConnection);
        const call = workspace.newBlock('procedures_callreturn');
        call.renameProcedure(call.getProcedureCall(), 'mission');
        setter.getInput('VALUE').connection.connect(call.outputConnection);
    `);
    await runProgram(harness);
    assert.equal(flew, true);
    assert.equal(harness.getElementById('variableValues').children[0].textContent, 'answer = 4');
});

test('Blockly can stop an empty infinite loop without executing the next block', async () => {
    const harness = loadBlockly();
    let nextCommand = false;
    let resume;
    harness.context.drone.takeOff = async () => { nextCommand = true; };
    harness.context.sleep = () => new Promise(resolve => { resume = resolve; });
    harness.evaluate(`
        const loop = workspace.newBlock('controls_whileUntil');
        const condition = workspace.newBlock('logic_boolean');
        condition.setFieldValue('TRUE', 'BOOL');
        loop.getInput('BOOL').connection.connect(condition.outputConnection);
        const takeoff = workspace.newBlock('take_off');
        loop.nextConnection.connect(takeoff.previousConnection);
    `);
    const running = harness.getElementById('runBtn').listeners.click();
    assert.equal(typeof resume, 'function', 'the empty loop yielded before cancellation');
    harness.evaluate('cancelBlocklyExecution()');
    resume();
    await running;
    assert.equal(nextCommand, false);
    assert.equal(harness.evaluate('run'), false);
    assert.deepEqual(harness.errors, []);
});
