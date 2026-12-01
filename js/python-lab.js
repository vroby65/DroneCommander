(function () {
    'use strict';

    // A restricted grammar for flight lessons. User source is only ever parsed as data.
    const maxSourceLength = 12000;
    const maxLoopIterations = 32;
    const maxSteps = 256;
    const maxNesting = 12;
    const maxCaptures = 64;
    const maxImageOperations = 256;
    const cameraLenses = new Set(['down', 'forward']);
    const methods = {
        connect: [], end: [], takeoff: [], land: [],
        move_forward: [[20, 500]], move_back: [[20, 500]],
        move_left: [[20, 500]], move_right: [[20, 500]],
        move_up: [[20, 500]], move_down: [[20, 500]],
        rotate_clockwise: [[1, 360]], rotate_counter_clockwise: [[1, 360]],
        send_rc_control: Array(4).fill([-100, 100]),
        get_height: [], get_battery: [], get_yaw: [], get_frame: [cameraLenses]
    };
    const telemetry = new Set(['get_height', 'get_battery', 'get_yaw']);
    const helpers = { abs: 1, round: 1, find_color: 2, pixel: 3 };
    const readableFields = new Set(['width', 'height', 'found', 'x', 'y', 'area', 'r', 'g', 'b', 'a']);
    const add = new Set(['+', '-']);
    const multiply = new Set(['*', '/']);
    const compare = new Set(['==', '!=', '<', '<=', '>', '>=']);
    const conjunction = new Set(['and']);
    const disjunction = new Set(['or']);
    const reserved = new Set([
        'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
        'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import',
        'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
        'True', 'try', 'while', 'with', 'yield', 'Tello', 'print', 'range', ...Object.keys(helpers)
    ]);

    function validateCommand(method, args) {
        if (method === 'print') {
            if (args.length > 8 || args.some(value =>
                typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value))) {
                throw new Error('print() accepts up to 8 text, number or truth values');
            }
            return;
        }
        if (method === 'get_frame') {
            if (args.length !== 1 || !cameraLenses.has(args[0])) throw new Error('Choose the "down" or "forward" camera');
            return;
        }
        if (!Object.hasOwn(methods, method)) throw new Error('Unsupported Tello method');
        const ranges = methods[method];
        if (args.length !== ranges.length) throw new Error(method + '() needs ' + ranges.length + ' arguments');
        ranges.forEach(([min, max], index) => {
            const value = args[index];
            if (!Number.isInteger(value) || value < min || value > max) {
                throw new Error(method + '() argument ' + (index + 1) + ' needs an integer between ' + min + ' and ' + max);
            }
        });
    }

    function validateFrame(frame) {
        const { width, height, pixels } = frame ?? {};
        const byteArray = ArrayBuffer.isView(pixels) && pixels.BYTES_PER_ELEMENT === 1 &&
            Object.prototype.toString.call(pixels) !== '[object Int8Array]';
        if (!Number.isInteger(width) || width < 1 || width > 160 ||
            !Number.isInteger(height) || height < 1 || height > 120 ||
            !byteArray || pixels.length !== width * height * 4) {
            throw new Error('Invalid camera frame received from the simulator');
        }
    }

    function getColorMatch(color) {
        if (color === 'magenta') {
            return (red, green, blue) => red >= 125 && blue >= 105 &&
                green * 1.6 + 12 < Math.min(red, blue) && Math.abs(red - blue) < Math.max(red, blue) * 0.55;
        }
        if (color === 'yellow') {
            return (red, green, blue) => red >= 125 && green >= 125 &&
                blue * 1.65 + 12 < Math.min(red, green) && Math.abs(red - green) < Math.max(red, green) * 0.4;
        }
        throw new Error('Choose "magenta" or "yellow"');
    }

    function findColor({ width, height }, pixels, color) {
        const matches = getColorMatch(color);
        let count = 0;
        let sumX = 0;
        let sumY = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const index = 4 * (y * width + x);
                if (pixels[index + 3] < 128 || !matches(pixels[index], pixels[index + 1], pixels[index + 2])) continue;
                count++;
                sumX += x + 0.5;
                sumY += y + 0.5;
            }
        }
        if (count < 4) return { found: false, x: 0, y: 0, area: 0 };
        return {
            found: true,
            x: 2 * sumX / (count * width) - 1,
            y: 1 - 2 * sumY / (count * height),
            area: count / (width * height)
        };
    }

    function readPixel({ width, height }, pixels, x, y) {
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height) {
            throw new Error('Pixel coordinates must be integers inside the camera frame');
        }
        const offset = (y * width + x) * 4;
        return { r: pixels[offset], g: pixels[offset + 1], b: pixels[offset + 2], a: pixels[offset + 3] };
    }

    function readLine(text, line) {
        const error = message => new Error('Line ' + line + ': ' + message);
        const indent = text.match(/^ */)[0].length;
        if (text[indent] === '\t') throw error('Indent with spaces');
        const lexer = /[ \t]*([A-Za-z_]\w*|(?:0|[1-9]\d*)(?:\.\d+)?|'(?:[^'\\]|\\[nrt\\'"])*'|"(?:[^"\\]|\\[nrt\\'"])*"|==|!=|<=|>=|[<>=.,():+*/-]|#.*)/gy;
        const tokens = [];
        const body = text.trimEnd();
        lexer.lastIndex = indent;
        while (lexer.lastIndex < body.length) {
            const match = lexer.exec(body);
            if (!match) throw error('Unsupported syntax');
            if (match[1][0] === '#') break;
            tokens.push(match[1]);
        }
        return { indent, line, tokens, error };
    }

    function parseStatement({ line, tokens, error }) {
        let cursor = 0;
        const peek = offset => tokens[cursor + (offset || 0)];
        const accept = token => {
            if (peek() !== token) return false;
            cursor++;
            return true;
        };
        function expect(token) {
            if (!accept(token)) throw error('Expected "' + token + '"');
        }
        function name() {
            const token = tokens[cursor++];
            if (!/^[A-Za-z_]\w*$/.test(token || '') || reserved.has(token)) throw error('Expected a variable name');
            return token;
        }
        function args(depth) {
            expect('(');
            const values = [];
            while (peek() !== ')') {
                if (values.length === 8) throw error('At most 8 arguments are supported');
                values.push(expression(depth));
                if (!accept(',')) break;
            }
            expect(')');
            return values;
        }
        function flightCall(receiver, method, depth) {
            if (!Object.hasOwn(methods, method)) throw error('Unsupported Tello method "' + method + '"');
            const values = args(depth);
            if (values.length !== methods[method].length) throw error(method + '() needs ' + methods[method].length + ' arguments');
            return { kind: 'call', receiver, method, args: values };
        }
        function call(depth) {
            if (accept('print')) return { kind: 'call', method: 'print', args: args(depth) };
            const receiver = name();
            expect('.');
            return flightCall(receiver, name(), depth);
        }
        function readableAttribute(object) {
            if (!accept('.')) return object;
            const field = name();
            if (!readableFields.has(field)) throw error('Unsupported readable field "' + field + '"');
            return { kind: 'attribute', object, field };
        }
        function atom(depth) {
            if (depth > maxNesting) throw error('Expression nesting limit reached');
            const token = peek();
            if (accept('+') || accept('-')) return { kind: 'unary', operator: token, value: atom(depth + 1) };
            if (accept('(')) {
                const value = expression(depth + 1);
                expect(')');
                return readableAttribute(value);
            }
            if (accept('True') || accept('False')) return { kind: 'literal', value: token === 'True' };
            if (/^\d/.test(token || '')) {
                cursor++;
                return { kind: 'literal', value: Number(token) };
            }
            if (/^['"]/.test(token || '')) {
                cursor++;
                const escapes = { n: '\n', r: '\r', t: '\t' };
                return { kind: 'literal', value: token.slice(1, -1).replace(/\\(.)/g, (_, ch) => escapes[ch] ?? ch) };
            }
            if (Object.hasOwn(helpers, token)) {
                cursor++;
                const values = args(depth + 1);
                if (values.length !== helpers[token]) throw error(token + '() needs ' + helpers[token] + ' arguments');
                return readableAttribute({ kind: 'helper', name: token, args: values });
            }
            const receiver = name();
            if (peek() === '.' && peek(2) === '(') {
                expect('.');
                const method = name();
                if (!telemetry.has(method) && method !== 'get_frame') throw error('Only telemetry and camera calls return a value');
                return readableAttribute(flightCall(receiver, method, depth + 1));
            }
            return readableAttribute({ kind: 'variable', name: receiver });
        }
        function readOperators(item, operators, depth, kind = 'math') {
            const first = item(depth);
            const terms = [];
            while (operators.has(peek())) terms.push([tokens[cursor++], item(depth)]);
            return terms.length ? { kind, first, terms } : first;
        }
        const product = depth => readOperators(atom, multiply, depth);
        const sum = depth => readOperators(product, add, depth);
        const comparison = depth => readOperators(sum, compare, depth, 'compare');
        function not(depth) {
            if (depth > maxNesting) throw error('Expression nesting limit reached');
            return accept('not') ? { kind: 'not', value: not(depth + 1) } : comparison(depth);
        }
        const and = depth => readOperators(not, conjunction, depth, 'and');
        const expression = depth => readOperators(and, disjunction, depth, 'or');

        let statement;
        if (accept('from')) {
            expect('djitellopy');
            expect('import');
            expect('Tello');
            statement = { kind: 'import' };
        } else if (accept('for')) {
            const variable = name();
            expect('in');
            expect('range');
            const range = args(0);
            if (range.length < 1 || range.length > 3) throw error('range() needs 1 to 3 arguments');
            expect(':');
            statement = { kind: 'loop', variable, range };
        } else if (accept('if')) {
            const condition = expression(0);
            expect(':');
            statement = { kind: 'if', condition };
        } else if (accept('break')) {
            statement = { kind: 'break' };
        } else if (peek(1) === '=') {
            const variable = name();
            expect('=');
            if (accept('Tello')) {
                expect('(');
                expect(')');
                statement = { kind: 'drone', variable };
            } else {
                statement = { kind: 'assignment', variable, value: expression(0) };
            }
        } else {
            statement = call(0);
        }
        if (cursor < tokens.length) throw error('Unexpected token "' + peek() + '"');
        return { ...statement, line };
    }

    function parseScript(source) {
        if (typeof source !== 'string' || source.length > maxSourceLength) {
            throw new Error('Use a script of at most ' + maxSourceLength + ' characters');
        }
        const lines = source.split(/\r\n?|\n/).map((text, index) => readLine(text, index + 1))
            .filter(line => line.tokens.length);
        if (!lines.length) throw new Error('Enter a flight script');
        let index = 0;
        function nested(current, depth, inLoop) {
            if (depth >= maxNesting) throw current.error('Statement nesting limit reached');
            const next = lines[index];
            if (!next || next.indent <= current.indent) throw current.error('Indent the statements inside the block');
            return block(next.indent, depth + 1, inLoop);
        }
        function block(indent, depth, inLoop = false) {
            const statements = [];
            while (index < lines.length && lines[index].indent >= indent) {
                const current = lines[index++];
                if (current.indent !== indent) throw current.error('Unexpected indentation');
                const statement = parseStatement(current);
                if (statement.kind === 'break' && !inLoop) throw current.error('Use break inside a loop');
                if (statement.kind === 'loop') statement.body = nested(current, depth, true);
                if (statement.kind === 'if') {
                    statement.body = nested(current, depth, inLoop);
                    const alternative = lines[index];
                    if (alternative?.indent === indent && alternative.tokens[0] === 'else') {
                        if (alternative.tokens.length !== 2 || alternative.tokens[1] !== ':') {
                            throw alternative.error('Expected "else:"');
                        }
                        index++;
                        statement.alternative = nested(alternative, depth, inLoop);
                    }
                }
                statements.push(statement);
            }
            return statements;
        }
        return block(0, 0);
    }

    async function runScript(source, dispatch) {
        const script = parseScript(source);
        const variables = new Map();
        const framePixels = new WeakMap();
        const drone = Symbol('Tello');
        let imported = false;
        let connected = false;
        let steps = maxSteps;
        let commands = maxSteps;
        let captures = maxCaptures;
        let imageOperations = maxImageOperations;
        const number = value => {
            if (!Number.isFinite(value)) throw new Error('Expected a finite number');
            return value;
        };
        const evaluateArgs = async expressions => {
            const values = [];
            for (const expression of expressions) values.push(await evaluate(expression));
            return values;
        };
        async function call({ receiver, method, args }) {
            if (method !== 'print') {
                if (variables.get(receiver) !== drone) throw new Error('Create a Tello() and assign it to ' + receiver);
                if (method !== 'connect' && !connected) throw new Error('Call connect() first');
            }
            const values = await evaluateArgs(args);
            validateCommand(method, values);
            if (--commands < 0) throw new Error('script command limit reached');
            if (method === 'get_frame' && --captures < 0) throw new Error('script camera capture limit reached');
            const result = await dispatch({ method, args: values });
            if (method === 'connect') connected = true;
            if (method === 'end') connected = false;
            if (method === 'get_frame') {
                validateFrame(result);
                const frame = { width: result.width, height: result.height };
                framePixels.set(frame, result.pixels);
                return frame;
            }
            return telemetry.has(method) ? number(result) : undefined;
        }
        async function helper({ name, args }) {
            const values = await evaluateArgs(args);
            if (name === 'abs') return Math.abs(number(values[0]));
            if (name === 'round') {
                const value = number(values[0]);
                const floor = Math.floor(value);
                // Python rounds halfway values toward the nearest even integer.
                return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
            }
            if (--imageOperations < 0) throw new Error('script image operation limit reached');
            const [frame, ...parameters] = values;
            const pixels = framePixels.get(frame);
            if (!pixels) throw new Error(name + '() needs a camera frame as its first argument');
            return name === 'find_color' ? findColor(frame, pixels, ...parameters) :
                readPixel(frame, pixels, ...parameters);
        }
        const math = {
            '+': (a, b) => a + b,
            '-': (a, b) => a - b,
            '*': (a, b) => a * b,
            '/': (a, b) => a / b
        };
        // Python Booleans compare equal to their integer values. Keep text distinct.
        const equalityValue = value => typeof value === 'boolean' ? Number(value) : value;
        const comparisons = {
            '==': (a, b) => equalityValue(a) === equalityValue(b),
            '!=': (a, b) => equalityValue(a) !== equalityValue(b),
            '<': (a, b) => a < b,
            '<=': (a, b) => a <= b,
            '>': (a, b) => a > b,
            '>=': (a, b) => a >= b
        };
        async function evaluate(expression) {
            switch (expression.kind) {
                case 'literal': return expression.value;
                case 'variable': {
                    const value = variables.get(expression.name);
                    if (value === undefined || value === drone) throw new Error('Unknown value "' + expression.name + '"');
                    return value;
                }
                case 'call': return call(expression);
                case 'helper': return helper(expression);
                case 'attribute': {
                    const object = await evaluate(expression.object);
                    if (typeof object !== 'object' || object === null || !Object.hasOwn(object, expression.field)) {
                        throw new Error('The value has no readable field "' + expression.field + '"');
                    }
                    return object[expression.field];
                }
                case 'not': return !await evaluate(expression.value);
                case 'and':
                case 'or': {
                    let result = await evaluate(expression.first);
                    for (const [, term] of expression.terms) {
                        if (expression.kind === 'and' ? !result : result) break;
                        result = await evaluate(term);
                    }
                    return result;
                }
                case 'compare': {
                    let left = await evaluate(expression.first);
                    for (const [operator, term] of expression.terms) {
                        const right = await evaluate(term);
                        if (typeof left === 'object' || typeof right === 'object') throw new Error('Compare text, numbers or truth values');
                        if (operator !== '==' && operator !== '!=' && typeof left !== typeof right) {
                            throw new Error('Compare values of the same type');
                        }
                        if (!comparisons[operator](left, right)) return false;
                        left = right;
                    }
                    return true;
                }
                case 'unary': {
                    const value = number(await evaluate(expression.value));
                    return expression.operator === '-' ? -value : value;
                }
                case 'math': {
                    let result = number(await evaluate(expression.first));
                    for (const [operator, term] of expression.terms) {
                        result = number(math[operator](result, number(await evaluate(term))));
                    }
                    return result;
                }
                default: throw new Error('Unsupported expression');
            }
        }
        async function execute(statements) {
            for (const statement of statements) {
                if (--steps < 0) throw new Error('Line ' + statement.line + ': script step limit reached');
                let loop;
                let branch;
                try {
                    switch (statement.kind) {
                        case 'import': imported = true; break;
                        case 'drone':
                            if (!imported) throw new Error('Import Tello with "from djitellopy import Tello" first');
                            variables.set(statement.variable, drone);
                            break;
                        case 'assignment': variables.set(statement.variable, await evaluate(statement.value)); break;
                        case 'call': await call(statement); break;
                        case 'if':
                            branch = await evaluate(statement.condition) ? statement.body : statement.alternative;
                            break;
                        case 'break': return true;
                        case 'loop': {
                            const values = await evaluateArgs(statement.range);
                            if (values.some(value => !Number.isSafeInteger(value))) throw new Error('range() needs integer arguments');
                            const [start, stop, step = 1] = values.length === 1 ? [0, values[0]] : values;
                            if (!step) throw new Error('range() step cannot be zero');
                            const count = Math.max(0, Math.ceil((stop - start) / step));
                            if (count > maxLoopIterations) throw new Error('loop limit is ' + maxLoopIterations + ' iterations');
                            loop = { start, step, count };
                            break;
                        }
                    }
                } catch (error) {
                    throw new Error('Line ' + statement.line + ': ' + error.message);
                }
                if (branch && await execute(branch)) return true;
                if (loop) {
                    for (let iteration = 0; iteration < loop.count; iteration++) {
                        variables.set(statement.variable, loop.start + iteration * loop.step);
                        if (await execute(statement.body)) break;
                    }
                }
            }
        }
        await execute(script);
    }

    if (typeof module === 'object' && module.exports) {
        module.exports = { runScript };
        return;
    }

    if (typeof document === 'undefined') {
        let started = false;
        let pending;
        self.onmessage = ({ data }) => {
            if (data.type === 'reply' && pending) {
                const { resolve, reject } = pending;
                pending = null;
                if (typeof data.error === 'string') reject(new Error(data.error));
                else resolve(data.value);
            } else if (data.type === 'run' && !started) {
                started = true;
                runScript(data.source, command => new Promise((resolve, reject) => {
                    pending = { resolve, reject };
                    self.postMessage({ type: 'command', ...command });
                })).then(
                    () => self.postMessage({ type: 'done' }),
                    error => self.postMessage({ type: 'error', text: error.message })
                );
            }
        };
        return;
    }

    const workerUrl = document.currentScript.src;
    window.DronePython = {
        run(source, dispatch, { signal } = {}) {
            return new Promise((resolve, reject) => {
                const abortError = () => new DOMException('Python script stopped', 'AbortError');
                if (signal?.aborted) {
                    reject(abortError());
                    return;
                }
                const worker = new Worker(workerUrl);
                let finished = false;
                const finish = error => {
                    if (finished) return;
                    finished = true;
                    worker.terminate();
                    signal?.removeEventListener('abort', abort);
                    if (error) reject(error);
                    else resolve();
                };
                const abort = () => finish(abortError());
                signal?.addEventListener('abort', abort, { once: true });
                worker.onerror = () => finish(new Error('Unable to start the Python Lab worker'));
                worker.onmessage = async ({ data }) => {
                    if (finished) return;
                    if (data.type === 'done') finish();
                    else if (data.type === 'error') finish(new Error(data.text));
                    else if (data.type === 'command') {
                        try {
                            validateCommand(data.method, data.args);
                            const value = await dispatch({ method: data.method, args: data.args });
                            if (finished) return;
                            if (data.method === 'get_frame') {
                                validateFrame(value);
                                // Keep the capture intact for on-page preview while transferring the worker's copy.
                                const pixels = new Uint8Array(value.pixels);
                                const frame = { width: value.width, height: value.height, pixels };
                                worker.postMessage({ type: 'reply', value: frame }, [pixels.buffer]);
                            } else {
                                worker.postMessage({ type: 'reply', value: telemetry.has(data.method) ? value : undefined });
                            }
                        } catch (error) {
                            if (!finished) worker.postMessage({ type: 'reply', error: error?.message || String(error) });
                        }
                    }
                };
                worker.postMessage({ type: 'run', source });
            });
        }
    };
})();
