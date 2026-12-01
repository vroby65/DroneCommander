// Browser flight ownership and input adapters. All movement uses the shared
// drone scene and collision checks. Blockly exports retain their legacy units.
const flightModeSelect = document.getElementById('flightMode');
const flightCameraSelect = document.getElementById('flightCamera');
const manualTakeoff = document.getElementById('manualTakeoff');
const manualLand = document.getElementById('manualLand');
const manualReset = document.getElementById('manualReset');
const manualTelemetry = document.getElementById('manualTelemetry');
const blocklyRunButton = document.getElementById('runBtn');
const flightModes = new Set(['blockly', 'flight', 'academy', 'python']);
const defaultFlightKeys = new Set(Object.values(manualFlight.defaultKeyboardBindings));
const flightKeys = new Set();
const { sceneUnitsPerMetre, profile: trainingProfile } = manualFlight;
const neutralControls = Object.freeze({ right: 0, forward: 0, up: 0, yaw: 0 });
let selectedFlightMode = null;
let motion = manualFlight.createMotion();
let flightRevision = 0;
let transition = null;
let collided = false;
let inputsSuspended = false;
let gamepadArmed = false;
let gamepadIndex = -1;
let activePythonSession = null;
let pythonControls = null;
let lastHudTime = -Infinity;
let lastSample = null;
let lastScriptedSpeed = 0;

const isManualMode = () => selectedFlightMode === 'flight' || selectedFlightMode === 'academy';
const readyToFly = () => Boolean(drone?.mesh && scenarioReady);
const canPilot = () => readyToFly() && drone.flying && !transition && !activeCommand &&
    !collisionEmergencyActive && !inputsSuspended;
const blocksFlightKeys = target => target.closest?.('input,select,textarea,[contenteditable]');
const inputSettings = window.droneCommanderControlSettings?.mount({
    settingsRoot: document.getElementById('flightControlSettings'),
    touchRoot: document.getElementById('touchFlightControls'),
    canPilot: () => isManualMode() && canPilot(),
    isManual: isManualMode,
    onChange: clearFlightInput,
});

function getFlightState(elapsed = 0) {
    const position = drone?.mesh?.position;
    const x = position?.x ?? 0;
    const y = position?.y ?? 0;
    const z = position?.z ?? 0;
    const ready = readyToFly();
    const flying = Boolean(drone?.flying);
    const usingPilotMotion = canPilot() && (isManualMode() || pythonControls);
    let phase = flying ? 'flying' : 'grounded';
    if (!ready) phase = scenarioLoadFailed ? 'unavailable' : 'loading';
    else if (collisionEmergencyActive) phase = 'collision';
    else if (transition) phase = transition;
    return {
        x: x / sceneUnitsPerMetre,
        y: y / sceneUnitsPerMetre,
        z: z / sceneUnitsPerMetre,
        altitude: position ? Math.max(0, y - getGroundHeightAt(x, z)) / sceneUnitsPerMetre : 0,
        heading: normalizeDegrees(-(drone?.direction || 0)),
        speed: usingPilotMotion ? Math.hypot(motion.x, motion.y, motion.z) : lastScriptedSpeed,
        ready,
        flying,
        collided,
        phase,
        elapsed,
        mode: selectedFlightMode,
        scenario: activeScenarioFile,
    };
}

function dispatchFlightEvent(name, detail = getFlightState()) {
    window.dispatchEvent(new CustomEvent(`dronecommander:${name}`, { detail }));
}

function clearFlightInput() {
    flightKeys.clear();
    inputSettings?.clearTouch();
    motion = manualFlight.createMotion();
    gamepadArmed = false;
    pythonControls = null;
    lastSample = null;
    lastScriptedSpeed = 0;
    if (drone?.mesh && selectedFlightMode !== 'blockly') {
        drone.mesh.rotation.x = 0;
        drone.mesh.rotation.z = 0;
    }
}

function releasePythonSession() {
    const session = activePythonSession;
    activePythonSession = null;
    session?.cancelTimer();
}

function resetPracticeFlight({ reason } = {}) {
    flightRevision++;
    transition = null;
    collided = false;
    clearFlightInput();
    releasePythonSession();
    cancelBlocklyExecution();
    cancelDroneVideoRecording();
    cancelDroneCommands();
    stopDroneSound();
    if (drone?.mesh) resetScene();
    const state = getFlightState();
    updateFlightControls(state);
    dispatchFlightEvent('flightreset', { ...state, reason });
}

function handlePracticeCollision() {
    flightRevision++;
    transition = null;
    collided = true;
    clearFlightInput();
    releasePythonSession();
    dispatchFlightEvent('collision');
}

function setPracticeFlightMode(mode) {
    if (!flightModes.has(mode)) throw new Error('Unknown flight mode');
    if (selectedFlightMode === mode) return;
    if (fullScreen) document.getElementById('toggleWebglBtn').click();
    selectedFlightMode = mode;
    document.body.dataset.mode = mode;
    flightModeSelect.value = mode;
    localStorage.setItem('droneCommanderMode', mode);
    resetPracticeFlight();
    if (drone) drone.speed = 1;
    setFlightCamera(flightCameraSelect.value);
    inputSettings?.updateMode();
    if (mode === 'blockly') Blockly.svgResize(workspace);
    updateViewerCanvases();
    dispatchFlightEvent('modechange');
}

function readManualControls() {
    if (inputSettings?.blocked || document.getElementById('photoRound').open) return neutralControls;
    const touches = inputSettings?.touchControls();
    if (touches) return touches;
    const gamepads = Array.from(navigator.getGamepads?.() ?? []);
    const gamepad = gamepads.find(pad => pad?.mapping === 'standard');
    if ((gamepad?.index ?? -1) !== gamepadIndex) {
        gamepadArmed = false;
        gamepadIndex = gamepad?.index ?? -1;
    }
    const controls = manualFlight.gamepadControls(gamepad, inputSettings?.gamepad);
    if (controls && Object.values(controls).every(value => value === 0)) gamepadArmed = true;
    if (flightKeys.size) return manualFlight.keyboardControls(flightKeys, inputSettings?.keyboard);
    return gamepadArmed && controls ? controls : neutralControls;
}

function applyPracticeMotion(dt, controls) {
    if (!dt || !(motion.x || motion.y || motion.z || motion.yaw ||
        controls.right || controls.up || controls.forward || controls.yaw)) return;
    const position = drone.mesh.position;
    const heading = normalizeDegrees(-drone.direction);
    const step = manualFlight.stepMotion(motion, heading, controls, dt);
    const floor = getSafeAltitudeAt(position.x, position.z, position.y);
    const nextX = position.x + step.x * sceneUnitsPerMetre;
    const nextY = position.y + step.y * sceneUnitsPerMetre;
    const nextZ = position.z + step.z * sceneUnitsPerMetre;
    if (nextY < floor) motion.y = 0;
    if ((step.x || step.y || step.z) && !setDroneFlightPosition(nextX, Math.max(nextY, floor), nextZ)) return;

    drone.direction = normalizeDegrees(drone.direction - step.yaw);
    drone.mesh.rotation.y = THREE.MathUtils.degToRad(drone.direction);
    const angle = THREE.MathUtils.degToRad(heading);
    drone.mesh.rotation.x = -0.14 * (motion.x * Math.sin(angle) - motion.z * Math.cos(angle));
    drone.mesh.rotation.z = -0.19 * (motion.x * Math.cos(angle) + motion.z * Math.sin(angle));
}

function updateFlightControls(state) {
    const stable = state.ready && !transition && !collisionEmergencyActive;
    manualTakeoff.disabled = !stable || state.flying;
    manualLand.disabled = !stable || !state.flying;
    manualReset.disabled = !drone?.mesh;
    blocklyRunButton.disabled = !stable || run || selectedFlightMode !== 'blockly';
    dispatchFlightEvent('flightstatus', state);

    if (!state.ready) {
        manualTelemetry.textContent = DroneLocale.t(state.phase === 'unavailable' ? 'Could not load the scenario' : 'Loading scenario…');
        return;
    }
    const phaseLabels = { grounded: 'On ground', flying: 'In flight', 'taking-off': 'Taking off', landing: 'Landing' };
    const label = state.collided ? 'Collision' : phaseLabels[state.phase];
    const heading = Math.round(state.heading) % 360;
    manualTelemetry.textContent = DroneLocale.t('{status}  ·  {altitude} m AGL  ·  {speed} m/s  ·  {heading}°', {
        status: DroneLocale.t(label),
        altitude: DroneLocale.number(state.altitude, 2),
        speed: DroneLocale.number(state.speed, 2),
        heading,
    });
}

function advanceFlightFrame(dt, timestamp) {
    if (selectedFlightMode === 'blockly') {
        if (timestamp - lastHudTime >= 100) {
            updateFlightControls(getFlightState());
            lastHudTime = timestamp;
        }
        return;
    }

    if (canPilot()) {
        if (isManualMode()) applyPracticeMotion(dt, readManualControls());
        if (pythonControls) applyPracticeMotion(dt, pythonControls);
    }

    const position = drone.mesh.position;
    lastScriptedSpeed = lastSample && dt > 0 ? position.distanceTo(lastSample) / (dt * sceneUnitsPerMetre) : 0;
    if (!lastSample) lastSample = position.clone();
    else lastSample.copy(position);
    const state = getFlightState(dt);
    if (timestamp - lastHudTime >= 100) {
        lastHudTime = timestamp;
        updateFlightControls(state);
        updateStatus();
    }
    dispatchFlightEvent('flightframe', state);
}

async function changeFlightHeight(takingOff) {
    if (!readyToFly() || transition || collisionEmergencyActive || takingOff === drone.flying) return;
    const revision = flightRevision;
    transition = takingOff ? 'taking-off' : 'landing';
    clearFlightInput();
    if (takingOff) collided = false;
    dispatchFlightEvent('flightphase');
    updateFlightControls(getFlightState());
    try {
        if (takingOff) {
            const { x, z } = drone.mesh.position;
            const target = getSafeAltitudeAt(x, z, drone.altitude) +
                trainingProfile.takeoffHeight * sceneUnitsPerMetre;
            await drone.takeOff(undefined, target);
        } else {
            await drone.land();
        }
    } finally {
        if (revision === flightRevision) {
            transition = null;
            clearFlightInput();
            updateFlightControls(getFlightState());
            dispatchFlightEvent('flightphase');
        }
    }
}

function initializeFlightControls() {
    const savedMode = localStorage.getItem('droneCommanderMode');
    setPracticeFlightMode(flightModes.has(savedMode) ? savedMode : 'flight');
}

flightModeSelect.addEventListener('change', () => setPracticeFlightMode(flightModeSelect.value));
flightCameraSelect.addEventListener('change', () => setFlightCamera(flightCameraSelect.value));
manualTakeoff.addEventListener('click', () => {
    if (!isManualMode()) return;
    initAudio();
    changeFlightHeight(true).catch(error => console.error('Unable to take off:', error));
});
manualLand.addEventListener('click', () => {
    if (isManualMode()) changeFlightHeight(false).catch(error => console.error('Unable to land:', error));
});
manualReset.addEventListener('click', resetPracticeFlight);
document.addEventListener('keydown', event => {
    if (!isManualMode() || inputsSuspended || inputSettings?.blocked || document.getElementById('photoRound').open ||
        event.altKey || event.ctrlKey || event.metaKey || blocksFlightKeys(event.target)) return;
    const mappedKey = inputSettings ? inputSettings.hasKey(event.code) : defaultFlightKeys.has(event.code);
    if (!mappedKey) return;
    event.preventDefault();
    if (!event.repeat && canPilot()) flightKeys.add(event.code);
});
document.addEventListener('keyup', event => flightKeys.delete(event.code));
document.addEventListener('focusin', event => {
    if (flightKeys.size && blocksFlightKeys(event.target)) clearFlightInput();
});
function suspendFlightInput() {
    inputsSuspended = true;
    if (activePythonSession) resetPracticeFlight({ reason: 'focus-lost' });
    else clearFlightInput();
}

window.addEventListener('blur', suspendFlightInput);
window.addEventListener('focus', () => { inputsSuspended = false; });
document.addEventListener('visibilitychange', () => {
    inputsSuspended = document.hidden || !document.hasFocus();
    if (inputsSuspended) suspendFlightInput();
});
// A viewport change can move or rotate the pads while a finger is still captured.
function releaseTouchOnViewportChange() {
    if (inputSettings?.touchControls()) clearFlightInput();
}
window.addEventListener('resize', releaseTouchOnViewportChange);
window.screen.orientation?.addEventListener('change', releaseTouchOnViewportChange);
window.addEventListener('gamepaddisconnected', event => {
    if (isManualMode() && event.gamepad.index === gamepadIndex) clearFlightInput();
});

function startPythonFlight() {
    if (selectedFlightMode !== 'python' || !readyToFly()) throw new Error('Open Python Lab and wait for the scenario');
    if (activePythonSession) throw new Error('A Python program is already running');
    initAudio();
    resetPracticeFlight();
    let scheduled = null;
    let busy = false;

    const ensureActive = () => {
        if (activePythonSession !== session) throw new Error('The flight was interrupted');
    };

    const wait = (seconds, limit) => new Promise(resolve => {
        const duration = Math.max(0, Math.min(limit, seconds)) * 1000;
        const id = setTimeout(() => {
            scheduled = null;
            resolve();
        }, duration);
        scheduled = { id, resolve };
    });

    const session = {
        async command(name, ...args) {
            ensureActive();
            if (busy) throw new Error('A flight command is already running');
            if (args.some(value => !Number.isFinite(value))) throw new Error('Flight arguments must be finite numbers');
            busy = true;
            try {
                if (name === 'takeoff' || name === 'land') {
                    await changeFlightHeight(name === 'takeoff');
                } else if (name === 'wait') {
                    await wait(args[0] ?? 0, 60);
                } else {
                    if (!drone.flying) throw new Error('Take off before moving the drone');
                    if (name === 'move') {
                        const [right = 0, up = 0, forward = 0, speed = 0.55] = args;
                        const offset = resolveRelativeOffset(right, up, forward, drone.direction);
                        if (offset.length() > 10) throw new Error('A simulated move must be within 10 metres');
                        const target = offset.multiplyScalar(sceneUnitsPerMetre).add(drone.mesh.position);
                        drone.speed = THREE.MathUtils.clamp(speed, 0.1, 1.5) * sceneUnitsPerMetre / 20;
                        motion = manualFlight.createMotion();
                        await drone.moveToInternal(target.x, target.y, target.z, undefined, false);
                    } else if (name === 'turn') {
                        motion = manualFlight.createMotion();
                        await drone.changeAngle(args[0] ?? 0);
                    } else if (name === 'rc') {
                        const [right = 0, up = 0, forward = 0, yaw = 0, duration = 0.25] = args;
                        pythonControls = {
                            right: right / trainingProfile.horizontalSpeed,
                            up: up / trainingProfile.verticalSpeed,
                            forward: forward / trainingProfile.horizontalSpeed,
                            yaw: yaw / trainingProfile.yawSpeed,
                        };
                        await wait(duration, 2);
                        if (activePythonSession === session) pythonControls = neutralControls;
                    } else {
                        throw new Error(`Unsupported flight command: ${name}`);
                    }
                }
                ensureActive();
            } finally {
                busy = false;
            }
        },
        getState() {
            ensureActive();
            return getFlightState();
        },
        finish() {
            if (activePythonSession !== session) return;
            if (busy) throw new Error('Wait for the current flight command');
            releasePythonSession();
            clearFlightInput();
        },
        stop() {
            if (activePythonSession === session) resetPracticeFlight();
        },
        cancelTimer() {
            if (!scheduled) return;
            clearTimeout(scheduled.id);
            scheduled.resolve();
            scheduled = null;
        },
    };

    activePythonSession = session;
    return session;
}

window.droneCommanderFlight = {
    getState: getFlightState,
    setMode: setPracticeFlightMode,
    reset: resetPracticeFlight,
    startPython: startPythonFlight,
};
