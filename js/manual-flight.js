// SI motion for the training arena. Scene scale is an approximate conversion
// based on the model span. Blockly programs keep their original scene units.
const manualFlight = (() => {
    const sceneUnitsPerMetre = 40;
    const profile = Object.freeze({
        takeoffHeight: 0.32,
        horizontalSpeed: 0.85,
        verticalSpeed: 0.55,
        yawSpeed: 100,
        acceleration: 3,
        braking: 4.5,
        yawAcceleration: 360,
        maxFrameSeconds: 0.05,
    });
    const createMotion = () => ({ x: 0, y: 0, z: 0, yaw: 0 });
    const clampAxis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    const approach = (value, target, limit) => value + Math.max(-limit, Math.min(limit, target - value));
    const defaultKeyboardBindings = Object.freeze({
        up: 'KeyW', down: 'KeyS',
        yawLeft: 'KeyA', yawRight: 'KeyD',
        forward: 'ArrowUp', backward: 'ArrowDown',
        left: 'ArrowLeft', right: 'ArrowRight',
    });
    const defaultGamepadBindings = Object.freeze({
        right: Object.freeze({ axis: 2, reverse: false }),
        up: Object.freeze({ axis: 1, reverse: false }),
        forward: Object.freeze({ axis: 3, reverse: false }),
        yaw: Object.freeze({ axis: 0, reverse: false }),
    });

    function stepMotion(motion, heading, controls, elapsed, tuning = profile) {
        const dt = Math.max(0, Math.min(elapsed || 0, tuning.maxFrameSeconds));
        const { x, y, z, yaw } = motion;
        const forward = clampAxis(controls.forward);
        const right = clampAxis(controls.right);
        const up = clampAxis(controls.up);
        const turn = clampAxis(controls.yaw);
        const strafeMagnitude = Math.hypot(forward, right);
        const speed = tuning.horizontalSpeed / Math.max(1, strafeMagnitude);
        const angle = heading * Math.PI / 180;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        // A heading of 0 faces world -X. Clockwise yaw turns toward world -Z.
        const targetX = (right * sin - forward * cos) * speed;
        const targetZ = (-right * cos - forward * sin) * speed;
        const deltaX = targetX - x;
        const deltaZ = targetZ - z;
        const deltaLength = Math.hypot(deltaX, deltaZ);
        const acceleration = strafeMagnitude ? tuning.acceleration : tuning.braking;
        const fraction = deltaLength ? Math.min(1, dt * acceleration / deltaLength) : 0;
        motion.x = fraction === 1 ? targetX : x + deltaX * fraction;
        motion.z = fraction === 1 ? targetZ : z + deltaZ * fraction;
        motion.y = approach(y, up * tuning.verticalSpeed, dt * (up ? tuning.acceleration : tuning.braking));
        motion.yaw = approach(yaw, turn * tuning.yawSpeed, dt * tuning.yawAcceleration);
        return {
            x: (x + motion.x) * dt / 2,
            y: (y + motion.y) * dt / 2,
            z: (z + motion.z) * dt / 2,
            yaw: (yaw + motion.yaw) * dt / 2,
        };
    }

    function keyboardControls(keys, bindings = defaultKeyboardBindings) {
        const pressed = action => Number(keys.has(bindings[action]));
        return {
            right: pressed('right') - pressed('left'),
            up: pressed('up') - pressed('down'),
            forward: pressed('forward') - pressed('backward'),
            yaw: pressed('yawRight') - pressed('yawLeft'),
        };
    }

    function gamepadControls(gamepad, bindings = defaultGamepadBindings) {
        if (gamepad?.mapping !== 'standard' || (gamepad.axes?.length ?? 0) < 4) return null;
        const readAxis = ({ axis, reverse }) => {
            const bounded = clampAxis(gamepad.axes[axis]);
            const deadZone = 0.15;
            const direction = Boolean(axis % 2) === reverse ? 1 : -1;
            return direction * Math.sign(bounded) * Math.max(0, (Math.abs(bounded) - deadZone) / (1 - deadZone)) || 0;
        };
        return {
            right: readAxis(bindings.right),
            up: readAxis(bindings.up),
            forward: readAxis(bindings.forward),
            yaw: readAxis(bindings.yaw),
        };
    }

    return {
        sceneUnitsPerMetre, profile, createMotion, stepMotion,
        defaultKeyboardBindings, defaultGamepadBindings, keyboardControls, gamepadControls,
    };
})();

if (typeof module === 'object' && module.exports) module.exports = manualFlight;
