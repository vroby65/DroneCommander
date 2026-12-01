const test = require('node:test');
const assert = require('node:assert/strict');
const { compile } = require('../js/flight-recording.js');

test('a forward leg, clockwise turn and second leg become editable moves in both labs', () => {
    const track = [[0, 0, .4, 0, 0], [1, -.5, .4, 0, 0], [2, -1, .4, 0, 0],
        [3, -1, .4, 0, 90], [4, -1, .4, -1, 90]];
    const program = compile(track, 40);
    assert.deepEqual(program.python.match(/drone\.(?:move_|rotate_).*$/gm),
        ['drone.move_forward(100)', 'drone.rotate_clockwise(90)', 'drone.move_forward(100)']);
    assert.match(program.xml, /type="set_altitude".*?>16<\/field>/);
    assert.equal((program.xml.match(/type="walk"/g) || []).length, 2);
    assert.match(program.xml, /name="NUM">40<\/field>/);
});

test('preserves a reversal, heading wrap, vertical movement and Python distance limits', () => {
    const track = [[0, 0, .4, 0, 0], [1, -5.1, .4, 0, 0], [2, 0, .4, 0, 0],
        [3, 0, .4, 0, 350], [4, 0, 1.4, 0, 350]];
    const { python } = compile(track, 40);
    assert.match(python, /rotate_counter_clockwise\(10\)/);
    assert.match(python, /move_up\(100\)/);
    for (const direction of ['forward', 'back']) {
        const moves = [...python.matchAll(new RegExp('move_' + direction + '\\((\\d+)\\)', 'g'))].map(m => +m[1]);
        assert.ok(moves.every(n => n >= 20 && n <= 500));
        assert.equal(moves.reduce((a, b) => a + b, 0), 510);
    }
});

test('sub-minimum Python moves are reported while Blockly retains the distance', () => {
    const result = compile([[0, 0, .4, 0, 0], [1, 0, .4, -.08, 0]], 40);
    assert.ok(result.shortMoves);
    assert.match(result.xml, /type="slide".*?>3.2<\/field>/);
    assert.doesNotMatch(result.python, /move_right/);
});
