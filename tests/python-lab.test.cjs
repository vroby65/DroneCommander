const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const { Worker } = require('node:worker_threads');
const { runScript } = require('../js/python-lab.js');

const filename = require.resolve('../js/python-lab.js');
const setup = `from djitellopy import Tello
drone = Tello()
drone.connect()`;

// Adapt Node's real worker transport to the browser worker interface.
function createBrowserApi() {
  class BrowserWorker {
    constructor() {
      this.thread = new Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        const { readFileSync } = require('node:fs');
        const { runInNewContext } = require('node:vm');
        const self = { postMessage: value => parentPort.postMessage(value) };
        runInNewContext(readFileSync(workerData, 'utf8'), { self });
        parentPort.on('message', data => self.onmessage({ data }));
      `, { eval: true, workerData: filename });
      this.thread.on('message', data => this.onmessage({ data }));
      this.thread.on('error', error => this.onerror(error));
    }

    postMessage(data) { this.thread.postMessage(data); }
    terminate() { this.thread.terminate(); }
  }
  const window = {};
  runInNewContext(readFileSync(filename, 'utf8'), {
    document: { currentScript: { src: filename } },
    window,
    Worker: BrowserWorker,
    DOMException
  });
  return window.DronePython;
}

test('Python Lab executes a square and uses telemetry returned by the simulator', async () => {
  const calls = [];
  await runScript(`${setup}
drone.takeoff()
distance = 20 * (2 + 3)
for side in range(4):
    drone.move_forward(distance)
    drone.rotate_clockwise(90)
print('Height #1', drone.get_height()) # show live telemetry
drone.land()
drone.end()`, async command => {
    calls.push(command);
    if (command.method === 'get_height') return 82;
  });

  assert.deepEqual(calls, [
    { method: 'connect', args: [] },
    { method: 'takeoff', args: [] },
    { method: 'move_forward', args: [100] },
    { method: 'rotate_clockwise', args: [90] },
    { method: 'move_forward', args: [100] },
    { method: 'rotate_clockwise', args: [90] },
    { method: 'move_forward', args: [100] },
    { method: 'rotate_clockwise', args: [90] },
    { method: 'move_forward', args: [100] },
    { method: 'rotate_clockwise', args: [90] },
    { method: 'get_height', args: [] },
    { method: 'print', args: ['Height #1', 82] },
    { method: 'land', args: [] },
    { method: 'end', args: [] }
  ]);
});

test('Python Lab rejects unsupported browser, file and network operations before dispatching commands', async () => {
  for (const line of ['import js', 'import socket', 'print(open("sample.txt"))', 'drone.streamon()', 'window.localStorage']) {
    const calls = [];
    await assert.rejects(runScript(`${setup}\n${line}`, command => calls.push(command)), /Line 4:/);
    assert.deepEqual(calls, []);
  }
});

test('Python Lab bounds loops and rejects invalid movement and radio control inputs', async () => {
  const calls = [];
  const dispatch = command => calls.push(command);
  await assert.rejects(runScript(`${setup}\nfor n in range(100000):\n    print(n)`, dispatch), /loop limit/);
  await assert.rejects(runScript(`${setup}\ndrone.move_forward(501)`, dispatch), /20 and 500/);
  await assert.rejects(runScript(`${setup}\ndrone.send_rc_control(-101, 0, 0, 0)`, dispatch), /-100 and 100/);
  await runScript(`${setup}\ndrone.send_rc_control(-25, 50, 0, 100)`, dispatch);
  assert.deepEqual(calls.slice(-1), [{ method: 'send_rc_control', args: [-25, 50, 0, 100] }]);
  assert.ok(calls.every(command => ['connect', 'send_rc_control'].includes(command.method)));
});

test('Python Lab applies its command budget to telemetry in expressions', async () => {
  const calls = [];
  await assert.rejects(runScript(setup + '\nfor n in range(32):\n    print(' +
    Array(8).fill('drone.get_height()').join(', ') + ')', command => {
    calls.push(command);
    return 82;
  }), /command limit/);
  assert.equal(calls.length, 256);
});

test('Python Lab waits for flight commands and stops dispatching when a command fails', async () => {
  const calls = [];
  await assert.rejects(runScript(`${setup}\ndrone.takeoff()\ndrone.land()`, async command => {
    await new Promise(resolve => setImmediate(resolve));
    calls.push(command.method);
    if (command.method === 'takeoff') throw new Error('Collision');
  }), /Line 4: Collision/);
  assert.deepEqual(calls, ['connect', 'takeoff']);
});

test('Python Lab worker relays simulator failures with the source line', { timeout: 3000 }, async () => {
  await assert.rejects(createBrowserApi().run(setup + '\ndrone.takeoff()', async command => {
    if (command.method === 'takeoff') throw new Error('Aircraft already in flight');
  }), /Line 4: Aircraft already in flight/);
});

test('aborting Python Lab stops pending worker execution', { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const takeoffStarted = Promise.withResolvers();
  const takeoffFinished = Promise.withResolvers();
  const calls = [];
  const result = createBrowserApi().run(setup + '\ndrone.takeoff()\ndrone.land()', async command => {
    calls.push(command.method);
    if (command.method === 'takeoff') {
      takeoffStarted.resolve();
      await takeoffFinished.promise;
    }
  }, { signal: controller.signal });
  const aborted = assert.rejects(result, { name: 'AbortError' });
  await takeoffStarted.promise;
  controller.abort();
  await aborted;
  takeoffFinished.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['connect', 'takeoff']);
});
