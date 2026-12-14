const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function measurement() {
    const node = () => ({
        children: [], style: {}, classList: { toggle() {} },
        append(...children) { this.children.push(...children); },
        querySelector() { return node(); }, setAttribute() {}, addEventListener() {},
        insertBefore(child) { this.append(child); }, remove() {}
    });
    const window = { addEventListener() {} };
    const context = vm.createContext({ window, localStorage: { getItem() { return null; } },
        document: { documentElement: { lang: 'it' }, getElementById: node, createElementNS: node } });
    vm.runInContext(read('libs/three.min.js'), context);
    // Reuse the simulator's actual angle convention and shortest-angle helper.
    vm.runInContext(read('js/drone-commands.js').split('// Convert local drone coordinates')[0]
        + '\n' + read('js/ruler.js').replace('return {start, reset, render, syncControls,',
            'return {describe, describeTurn, start, reset, render, syncControls,')
        + '\nwindow.measurement = measurementRuler;', context);
    return window.measurement;
}

test('relative ruler turns wrap around zero and keep the sign', () => {
    const { describeTurn } = measurement();
    assert.match(describeTurn(350, 10), /20° a destra$/);
    assert.match(describeTurn(10, 350), /20° a sinistra$/);
    assert.match(describeTurn(45, 45), /0° dritto$/);
    assert.match(describeTurn(0, 180), /180° inversione$/);
    assert.match(describeTurn(null, 10), /: —$/);
    assert.match(describeTurn(10, null), /: —$/);
});

test('each ruler leg has its own bearing; a vertical leg has none', () => {
    const { describe } = measurement();
    const a = {x: 0, y: 0, z: 0};
    const b = {x: -10, y: 0, z: 0};
    const c = {x: -10, y: 8, z: 0};
    const d = {x: -10, y: 8, z: -10};
    const first = describe(a, b, 350, true);
    assert.equal(first.angle, 0);
    assert.match(first.full, /∠ 0°.*Svolta dall’orientamento di partenza: 10° a destra$/);
    assert.equal(describe(b, c, first.angle).angle, null);
    const next = describe(c, d, first.angle);
    assert.equal(next.angle, 90);
    assert.match(next.full, /∠ 90°.*Svolta dal tratto precedente: 90° a destra$/);
});
