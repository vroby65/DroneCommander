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

    function keyboardControls(keys) {
        return {
            right: Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')),
            up: Number(keys.has('KeyW')) - Number(keys.has('KeyS')),
            forward: Number(keys.has('ArrowUp')) - Number(keys.has('ArrowDown')),
            yaw: Number(keys.has('KeyD')) - Number(keys.has('KeyA')),
        };
    }

    function gamepadControls(gamepad) {
        if (gamepad?.mapping !== 'standard' || gamepad.axes.length < 4) return null;
        const axis = value => {
            const bounded = clampAxis(value);
            const deadZone = 0.15;
            return Math.sign(bounded) * Math.max(0, (Math.abs(bounded) - deadZone) / (1 - deadZone));
        };
        return {
            right: axis(gamepad.axes[2]) || 0,
            up: -axis(gamepad.axes[1]) || 0,
            forward: -axis(gamepad.axes[3]) || 0,
            yaw: axis(gamepad.axes[0]) || 0,
        };
    }

    return { sceneUnitsPerMetre, profile, createMotion, stepMotion, keyboardControls, gamepadControls };
})();

if (typeof module === 'object' && module.exports) module.exports = manualFlight;
