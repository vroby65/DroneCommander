(function () {
    'use strict';

    // A restricted grammar for flight lessons. User source is only ever parsed as data.
    const maxSourceLength = 12000;
    const maxLoopIterations = 32;
    const maxSteps = 256;
    const maxNesting = 12;
    const methods = {
        connect: [], end: [], takeoff: [], land: [],
        move_forward: [[20, 500]], move_back: [[20, 500]],
        move_left: [[20, 500]], move_right: [[20, 500]],
        move_up: [[20, 500]], move_down: [[20, 500]],
        rotate_clockwise: [[1, 360]], rotate_counter_clockwise: [[1, 360]],
        send_rc_control: Array(4).fill([-100, 100]),
        get_height: [], get_battery: [], get_yaw: []
    };
    const telemetry = new Set(['get_height', 'get_battery', 'get_yaw']);
    const reserved = new Set([
        'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del',
        'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import',
        'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
        'True', 'try', 'while', 'with', 'yield', 'Tello', 'print', 'range'
    ]);

    function validateCommand(method, args) {
        if (method === 'print') {
            if (args.length > 8 || args.some(value => typeof value !== 'string' && !Number.isFinite(value))) {
                throw new Error('print() accepts up to 8 text or number values');
            }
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

    function readLine(text, line) {
        const error = message => new Error('Line ' + line + ': ' + message);
        const indent = text.match(/^ */)[0].length;
        if (text[indent] === '\t') throw error('Indent with spaces');
        const lexer = /[ \t]*([A-Za-z_]\w*|(?:0|[1-9]\d*)(?:\.\d+)?|'(?:[^'\\]|\\[nrt\\'"])*'|"(?:[^"\\]|\\[nrt\\'"])*"|[=.,():+*/-]|#.*)/gy;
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
        function call(depth) {
            if (accept('print')) return { kind: 'call', method: 'print', args: args(depth) };
            const receiver = name();
            expect('.');
            const method = name();
            if (!Object.hasOwn(methods, method)) throw error('Unsupported Tello method "' + method + '"');
            const values = args(depth);
            if (values.length !== methods[method].length) throw error(method + '() needs ' + methods[method].length + ' arguments');
            return { kind: 'call', receiver, method, args: values };
        }
        function atom(depth) {
            if (depth > maxNesting) throw error('Expression nesting limit reached');
            const token = peek();
            if (accept('+') || accept('-')) return { kind: 'unary', operator: token, value: atom(depth + 1) };
            if (accept('(')) {
                const value = expression(depth + 1);
                expect(')');
                return value;
            }
            if (/^\d/.test(token || '')) {
                cursor++;
                return { kind: 'literal', value: Number(token) };
            }
            if (/^['"]/.test(token || '')) {
                cursor++;
                const escapes = { n: '\n', r: '\r', t: '\t' };
                return { kind: 'literal', value: token.slice(1, -1).replace(/\\(.)/g, (_, ch) => escapes[ch] ?? ch) };
            }
            if (peek(1) === '.') {
                const value = call(depth + 1);
                if (!telemetry.has(value.method)) throw error('Only telemetry calls return a value');
                return value;
            }
            return { kind: 'variable', name: name() };
        }
        function readOperators(item, operators, depth) {
            const first = item(depth);
            const terms = [];
            while (operators.has(peek())) terms.push([tokens[cursor++], item(depth)]);
            return terms.length ? { kind: 'math', first, terms } : first;
        }
        const add = new Set(['+', '-']);
        const multiply = new Set(['*', '/']);
        const product = depth => readOperators(atom, multiply, depth);
        const expression = depth => readOperators(product, add, depth);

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
        function block(indent, depth) {
            const statements = [];
            while (index < lines.length && lines[index].indent >= indent) {
                const current = lines[index++];
                if (current.indent !== indent) throw current.error('Unexpected indentation');
                const statement = parseStatement(current);
                if (statement.kind === 'loop') {
                    if (depth >= maxNesting) throw current.error('Loop nesting limit reached');
                    const next = lines[index];
                    if (!next || next.indent <= indent) throw current.error('Indent the statements inside the loop');
                    statement.body = block(next.indent, depth + 1);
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
        const drone = Symbol('Tello');
        let imported = false;
        let connected = false;
        let steps = maxSteps;
        let commands = maxSteps;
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
            const result = await dispatch({ method, args: values });
            if (method === 'connect') connected = true;
            if (method === 'end') connected = false;
            return telemetry.has(method) ? number(result) : undefined;
        }
        const math = {
            '+': (a, b) => a + b,
            '-': (a, b) => a - b,
            '*': (a, b) => a * b,
            '/': (a, b) => a / b
        };
        async function evaluate(expression) {
            switch (expression.kind) {
                case 'literal': return expression.value;
                case 'variable': {
                    const value = variables.get(expression.name);
                    if (value === undefined || value === drone) throw new Error('Unknown number or text variable "' + expression.name + '"');
                    return value;
                }
                case 'call': return call(expression);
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
                try {
                    switch (statement.kind) {
                        case 'import': imported = true; break;
                        case 'drone':
                            if (!imported) throw new Error('Import Tello with "from djitellopy import Tello" first');
                            variables.set(statement.variable, drone);
                            break;
                        case 'assignment': variables.set(statement.variable, await evaluate(statement.value)); break;
                        case 'call': await call(statement); break;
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
                if (loop) {
                    for (let iteration = 0; iteration < loop.count; iteration++) {
                        variables.set(statement.variable, loop.start + iteration * loop.step);
                        await execute(statement.body);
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
                            if (!finished) worker.postMessage({ type: 'reply', value: telemetry.has(data.method) ? value : undefined });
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
