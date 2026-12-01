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

    postMessage(data, transferList) { this.thread.postMessage(data, transferList); }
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

test('Python Lab compares Booleans to numbers using Python equality rules', async () => {
  const output = [];
  await runScript(`
print(True == 1, False == 0, 1 == True, 0 == False)
print(True != 1, False != 0, True == 2, True == "1")`, ({ args }) => {
    output.push(args);
  });
  assert.deepEqual(output, [
    [true, true, true, true],
    [false, false, false, false]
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

function frameWithPatch(color) {
  const width = 8;
  const height = 6;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 1; y <= 2; y++) {
    for (let x = 6; x <= 7; x++) pixels.set(color, (y * width + x) * 4);
  }
  return { width, height, pixels };
}

test('the worker exposes camera pixels and observes a yellow patch in frame coordinates', { timeout: 3000 }, async () => {
  const frame = frameWithPatch([255, 218, 37, 255]);
  const calls = [];
  await createBrowserApi().run(`${setup}
frame = drone.get_frame("down")
patch = find_color(frame, "yellow")
sample = pixel(frame, 6, 1)
if patch.found and patch.area >= 0.08:
    print(frame.width, frame.height, sample.g, round(patch.x * 100), round(patch.y * 100))
else:
    print("No yellow patch")`, command => {
    calls.push({ ...command });
    if (command.method === 'get_frame') return frame;
  });
  assert.deepEqual(calls, [
    { method: 'connect', args: [] },
    { method: 'get_frame', args: ['down'] },
    { method: 'print', args: [8, 6, 218, 75, 33] }
  ]);
  assert.equal(frame.pixels[(1 * 8 + 6) * 4 + 1], 218, 'the host retains its preview pixels');
});

test('a vision loop responds to a missing marker and breaks after locating the next one', async () => {
  const observations = [
    frameWithPatch([31, 42, 34, 255]),
    frameWithPatch([255, 41, 157, 255])
  ];
  const calls = [];
  await runScript(`${setup}
for sample in range(10):
    target = find_color(drone.get_frame("forward"), "magenta")
    if target.found:
        if abs(target.x) > 0.25:
            drone.send_rc_control(round(target.x * 40), 0, 0, 0)
        break
    else:
        print("Searching")
drone.land()`, command => {
    calls.push(command);
    if (command.method === 'get_frame') return observations.shift();
  });
  assert.deepEqual(calls.map(command => command.method), [
    'connect', 'get_frame', 'print', 'get_frame', 'send_rc_control', 'land'
  ]);
  assert.deepEqual(calls[4].args, [30, 0, 0, 0]);
});

test('camera operations reject unsupported lenses, malformed data, and hidden fields', async () => {
  await assert.rejects(runScript(`${setup}\nframe = drone.get_frame("webcam")`, () => {}), /down.*forward/);
  await assert.rejects(runScript(`${setup}\nframe = drone.get_frame("down")`, command => {
    if (command.method === 'get_frame') return { width: 160, height: 120, pixels: new Uint8Array(4) };
  }), /invalid camera frame/i);
  const calls = [];
  await assert.rejects(runScript(`${setup}\nframe = drone.get_frame("down")\nprint(frame.pixels)`,
    command => calls.push(command)), /Unsupported readable field/);
  assert.deepEqual(calls, []);
});

test('pixel coordinates and the supported color names are validated', async () => {
  const dispatch = command => {
    if (command.method === 'get_frame') return frameWithPatch([255, 41, 157, 255]);
  };
  await assert.rejects(runScript(`${setup}\nframe = drone.get_frame("down")\nprint(pixel(frame, 8, 0).r)`, dispatch),
    /pixel coordinates/i);
  await assert.rejects(runScript(`${setup}\nframe = drone.get_frame("down")\nresult = find_color(frame, "purple")`, dispatch),
    /magenta.*yellow/);
});
