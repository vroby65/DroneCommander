// Drone simulation: shared state, serialized flight commands, scene loading,
// collision handling, audio, smoke trails, and rendering.

// Shared application and simulation state
let scene;
let camera;
let orbitCamera;
let planCamera;
let planViewRadius = 150;
let renderer;
let droneCamera;
let droneCameraRenderTarget;
let droneCameraPreviewScene;
let droneCameraPreviewCamera;
let droneVideoRecording = null;
let drone;
const droneVideoFrameRate = 30;
const defaultFlightAltitude = 10.0;
const getNumber = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};
const getDuration = value => {
    const duration = getNumber(value);
    return duration > 0 ? duration : 0;
};
const normalizeDegrees = angle => ((angle % 360) + 360) % 360;
const getShortestAngleDelta = (from, to) => ((to - from + 540) % 360) - 180;

// Convert local drone coordinates into Three.js world coordinates. X is lateral,
// Y is vertical, and Z is forward/backward relative to the current heading.
const resolveRelativeOffset = (x, y, z, direction) => {
    const forwardRad = THREE.MathUtils.degToRad(direction - 90);
    const rightRad = forwardRad - Math.PI / 2;
    return new THREE.Vector3(
        Math.sin(rightRad) * x + Math.sin(forwardRad) * z,
        y,
        Math.cos(rightRad) * x + Math.cos(forwardRad) * z
    );
};

// Build a cubic arc in the plane defined by the three path points. Computing
// the circle in 3D keeps vertical and tilted curves circular too, instead of
// reducing them to a parabolic fallback when their X/Z projection is a line.
const computeArcControls = (startPoint, viaPoint, targetPoint) => {
    const startToVia = viaPoint.clone().sub(startPoint);
    const startToTarget = targetPoint.clone().sub(startPoint);
    const normal = new THREE.Vector3().crossVectors(startToVia, startToTarget);
    const normalLengthSq = normal.lengthSq();
    const pointScale = startToVia.lengthSq() * startToTarget.lengthSq();
    if (pointScale === 0 || normalLengthSq <= pointScale * 1e-12) return null;

    const centerOffset = new THREE.Vector3()
        .crossVectors(startToTarget, normal)
        .multiplyScalar(startToVia.lengthSq())
        .add(
            new THREE.Vector3()
                .crossVectors(normal, startToVia)
                .multiplyScalar(startToTarget.lengthSq())
        )
        .multiplyScalar(1 / (2 * normalLengthSq));
    const center = startPoint.clone().add(centerOffset);
    const tangentAt = point => {
        const radius = point.clone().sub(center);
        if (radius.lengthSq() < 1e-12) return null;
        return new THREE.Vector3().crossVectors(normal, radius).normalize();
    };
    const startTangent = tangentAt(startPoint);
    const endTangent = tangentAt(targetPoint);
    if (!startTangent || !endTangent) return null;

    // A cubic Bezier is at 1/8 P0 + 3/8 P1 + 3/8 P2 + 1/8 P3
    // halfway through. Solve the two tangent lengths so it crosses viaPoint.
    const desired = viaPoint.clone()
        .sub(startPoint.clone().add(targetPoint).multiplyScalar(0.5))
        .multiplyScalar(1 / 0.375);
    const reverseEndTangent = endTangent.clone().multiplyScalar(-1);
    const tangentDot = startTangent.dot(reverseEndTangent);
    const determinant = 1 - tangentDot * tangentDot;
    let startLength;
    let endLength;

    if (Math.abs(determinant) > 1e-6) {
        const startProjection = startTangent.dot(desired);
        const endProjection = reverseEndTangent.dot(desired);
        startLength = (startProjection - tangentDot * endProjection) / determinant;
        endLength = (endProjection - tangentDot * startProjection) / determinant;
    } else {
        const combined = startTangent.clone().add(reverseEndTangent);
        const combinedLengthSq = combined.lengthSq();
        if (combinedLengthSq < 1e-6) return null;
        startLength = desired.dot(combined) / combinedLengthSq;
        endLength = startLength;
    }

    if (!Number.isFinite(startLength) || !Number.isFinite(endLength) || startLength <= 0 || endLength <= 0) {
        return null;
    }

    return {
        controlPoint1: startPoint.clone().add(startTangent.multiplyScalar(startLength)),
        controlPoint2: targetPoint.clone().sub(endTangent.multiplyScalar(endLength))
    };
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, getDuration(ms)));
const waitSeconds = seconds => sleep(Number(seconds) * 1000);
const graphicsProfiles = {
    performance: {
        pixelRatio: 0.75,
        shadows: false,
        shadowMapSize: 512,
        anisotropy: 1,
        smokeMax: 60,
        smokeInterval: 160,
        smokeRadius: 0.09
    },
    balanced: {
        pixelRatio: 1,
        shadows: true,
        shadowMapSize: 2048,
        anisotropy: 4,
        smokeMax: 140,
        smokeInterval: 90,
        smokeRadius: 0.12
    },
    quality: {
        pixelRatio: 1.5,
        shadows: true,
        shadowMapSize: 4096,
        anisotropy: 8,
        smokeMax: 240,
        smokeInterval: 45,
        smokeRadius: 0.16
    }
};
let graphicsProfileName = localStorage.getItem('graphicsProfile') || 'balanced';
let activeGraphicsProfile = graphicsProfiles[graphicsProfileName] || graphicsProfiles.balanced;
const launchPadHeight = 0.3;
const collisionPadding = 1.4;
const collisionEpsilon = 0.01;
const collisionLandingDuration = 300;
const collisionRayStartHeight = 10000;
const collisionRaycaster = new THREE.Raycaster();
const sceneryRaycaster = new THREE.Raycaster();
const sceneryBounds = new WeakMap();
const flightObstacleRay = new THREE.Ray();
const flightObstacleHit = new THREE.Vector3();
const flightPosition = new THREE.Vector3();
// Clearance for the spinning propellers, including while the drone banks.
const flightObstacleSidePadding = 6.5;
const flightObstacleOverheadPadding = 3.5;
let collisionMeshes = [];
let groundMeshes = [];
let flightObstacleBounds = [];
let collisionEmergencyActive = false;
let lastSafeDronePosition = null;
let directionalLight;
let droneGroundMarker;
let lastSmokeTime = 0;

// Camera state is updated by UI events and consumed by the render loop.
let isRightMouseDown = false;
const defaultCameraOffset = new THREE.Vector3(0, 5, 10).multiplyScalar(2.5);
const cameraOffset = defaultCameraOffset.clone();

let prevMousePos = {
    x: 0,
    y: 0
};
let cameraAngle = {
    x: 0,
    y: 0
};


// Serialized command execution
const commandQueue = [];
let activeCommand = null;
let animationGeneration = 0;

const processQueue = () => {
    if (activeCommand || !commandQueue.length) return;

    const command = commandQueue.shift();
    if (command.settled) {
        processQueue();
        return;
    }

    activeCommand = command;
    try {
        command.run();
    } catch (error) {
        command.reject(error);
    }
};

const addCommand = cmdFunction => {
    let command;
    const commandPromise = new Promise((resolve, reject) => {
        const settle = (error, cancelled = false) => {
            if (command.settled) return;
            command.settled = true;

            if (activeCommand === command) activeCommand = null;
            if (error && !cancelled) {
                reject(error);
            } else {
                resolve();
            }
            processQueue();
        };

        command = {
            settled: false,
            run: () => cmdFunction(() => settle()),
            reject: error => settle(error),
            cancel: () => settle(null, true)
        };
        commandQueue.push(command);
    });
    processQueue();
    return commandPromise;
};

// Stop both the current animation and every queued command. Cancelled command
// promises resolve so the generated program can reach its run-state checkpoint
// and exit without leaving an orphaned async execution behind.
const cancelDroneCommands = () => {
    animationGeneration++;

    const queuedCommands = commandQueue.splice(0);
    queuedCommands.forEach(command => command.cancel());
    if (activeCommand) activeCommand.cancel();
};

// Drive numeric animations with requestAnimationFrame while handling zero-duration
// commands synchronously. Every flight command completes through the same callback.
const animateProperty = (setter, from, to, duration, onComplete) => {
    const generation = animationGeneration;
    const safeDuration = getDuration(duration);
    if (safeDuration === 0) {
        setter(to);
        if (generation !== animationGeneration) return;
        if (onComplete) onComplete();
        return;
    }
    const startTime = performance.now();
    const step = timestamp => {
        if (generation !== animationGeneration) return;

        const progress = Math.max(0, Math.min((timestamp - startTime) / safeDuration, 1));
        setter(from + (to - from) * progress);
        if (generation !== animationGeneration) return;
        if (progress < 1) {
            requestAnimationFrame(step);
        } else if (onComplete) {
            onComplete();
        }
    };
    requestAnimationFrame(step);
};

// Terrain collision and graphics profiles
const registerCollisionMesh = mesh => {
    if (!mesh || !mesh.isMesh || mesh.userData.noCollision) return;
    if (mesh.name === 'flight-obstacle') {
        const bounds = new THREE.Box3().setFromObject(mesh);
        bounds.expandByVector(new THREE.Vector3(flightObstacleSidePadding, 0, flightObstacleSidePadding));
        bounds.min.y -= flightObstacleOverheadPadding;
        bounds.max.y += collisionPadding - collisionEpsilon;
        flightObstacleBounds.push(bounds);
        return;
    }
    collisionMeshes.push(mesh);
};

const registerGroundMesh = mesh => {
    if (!mesh || !mesh.isMesh || mesh.userData.noCollision) return;
    // The scene reset raycasts against the terrain before the next render.
    mesh.updateMatrixWorld(true);
    groundMeshes.push(mesh);
};

const collectCollisionMeshes = root => {
    root.traverse(obj => registerCollisionMesh(obj));
};

const getHeightAt = (meshes, x, z, ceiling = collisionRayStartHeight, fallback = 0) => {
    if (!meshes.length) return fallback;
    collisionRaycaster.set(
        new THREE.Vector3(x, ceiling, z),
        new THREE.Vector3(0, -1, 0)
    );
    const intersections = collisionRaycaster.intersectObjects(meshes, false);
    if (!intersections.length) return fallback;
    return intersections[0].point.y;
};

const getGroundHeightAt = (x, z) => getHeightAt(groundMeshes, x, z);

const getSafeAltitudeAt = (x, z, altitude = Infinity) => {
    // Support for landing is the highest surface BELOW the drone. A roof or
    // canopy above it is not a solid column down to the ground.
    const ceiling = Number.isFinite(altitude) ? altitude + collisionEpsilon : collisionRayStartHeight;
    let safeAltitude = Math.max(getGroundHeightAt(x, z),
        getHeightAt(collisionMeshes, x, z, ceiling, -Infinity)) + collisionPadding;
    // A crossbar or roof can support a landing when the drone is already above it.
    for (const { min, max } of flightObstacleBounds) {
        if (altitude >= max.y && x >= min.x && x <= max.x && z >= min.z && z <= max.z) {
            safeAltitude = Math.max(safeAltitude, max.y + collisionEpsilon);
        }
    }
    return safeAltitude;
};

const hitsFlightObstacle = (start, end) => {
    // Sweep the frame's movement so thin obstacles also work at high speed.
    flightObstacleRay.origin.copy(start);
    const distanceSquared = flightObstacleRay.direction.subVectors(end, start).lengthSq();
    return flightObstacleBounds.some(bounds => (
        bounds.containsPoint(start) || bounds.containsPoint(end) ||
        (distanceSquared > 0 &&
            flightObstacleRay.intersectBox(bounds, flightObstacleHit) &&
            flightObstacleHit.distanceToSquared(start) <= distanceSquared)
    ));
};

const hitsScenery = (start, end) => {
    const direction = new THREE.Vector3().subVectors(end, start);
    const distance = direction.length();
    if (distance === 0) return false;
    direction.multiplyScalar(1 / distance);

    // These meshes are static after scenario loading. Use their boxes only to
    // find candidates, never to declare a hit. Test both sides of actual faces.
    const sweep = new THREE.Box3().setFromPoints([start, end]);
    sweep.expandByVector(new THREE.Vector3(flightObstacleSidePadding,
        flightObstacleOverheadPadding, flightObstacleSidePadding));
    const candidates = collisionMeshes.filter(mesh => {
        if (groundMeshes.includes(mesh)) return false;
        let bounds = sceneryBounds.get(mesh);
        if (!bounds) {
            bounds = new THREE.Box3().setFromObject(mesh);
            sceneryBounds.set(mesh, bounds);
        }
        return bounds.intersectsBox(sweep);
    });
    if (!candidates.length) return false;

    const side = new THREE.Vector3(direction.z, 0, -direction.x);
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
    side.normalize().multiplyScalar(flightObstacleSidePadding);
    const origin = new THREE.Vector3();
    const reverse = direction.clone().negate();
    // Keep endpoint contact tolerance proportional to the segment. An absolute
    // margin would discard every crossing made in sufficiently short frames.
    const edgeTolerance = Math.min(1e-7, distance * 1e-6);
    sceneryRaycaster.near = 0;
    sceneryRaycaster.far = distance;
    // Sample the centre and sides of the drone, including its lower body and
    // propeller height. Starting/ending exactly on a surface isn't penetration.
    const intersects = (lateral, vertical, forward = 0) => {
        const shift = point => origin.copy(point).addScaledVector(side, lateral)
            .addScaledVector(extra, forward).setY(point.y + vertical);
        sceneryRaycaster.set(shift(start), direction);
        // An inward hit at the start also matters: the previous frame may have
        // stopped exactly on the wall. A hit only at the destination is contact.
        if (sceneryRaycaster.intersectObjects(candidates, false)
            .some(hit => hit.distance < distance - edgeTolerance)) return true;
        sceneryRaycaster.set(shift(end), reverse);
        return sceneryRaycaster.intersectObjects(candidates, false)
            .some(hit => hit.distance > edgeTolerance && hit.distance < distance - edgeTolerance);
    };
    const extra = new THREE.Vector3(0, 0, flightObstacleSidePadding);
    for (const lateral of [0, -1, 1]) {
        for (const vertical of [0, -collisionPadding, flightObstacleOverheadPadding]) {
            if (intersects(lateral, vertical)) return true;
        }
    }
    return Math.hypot(direction.x, direction.z) < 1e-4 &&
        (intersects(0, 0, -1) || intersects(0, 0, 1));
};

const isClearFlightPath = (start, end) => {
    if (hitsFlightObstacle(start, end) || hitsScenery(start, end)) return false;
    const steps = Math.min(256, Math.max(1, Math.ceil(start.distanceTo(end) / 4)));
    const point = new THREE.Vector3();
    for (let step = 1; step <= steps; step++) {
        point.lerpVectors(start, end, step / steps);
        if (point.y < getGroundHeightAt(point.x, point.z) + collisionPadding - collisionEpsilon) {
            return false;
        }
    }
    return true;
};

const getClearReturnCruise = (departure, target) => {
    // Use the horizontal route to find which scenery needs to be cleared.
    const route = new THREE.Ray(departure.clone(), target.clone().sub(departure).setY(0));
    const routeLengthSquared = route.direction.lengthSq();
    const footprint = new THREE.Box3();
    const crossesRoute = bounds => {
        footprint.copy(bounds);
        footprint.min.y = departure.y - 1;
        footprint.max.y = departure.y + 1;
        if (footprint.containsPoint(departure)) return true;
        const hit = route.intersectBox(footprint, flightObstacleHit);
        return hit && hit.distanceToSquared(departure) <= routeLengthSquared;
    };
    let cruiseAltitude = Math.max(departure.y, target.y);
    const meshBounds = new THREE.Box3();
    for (const mesh of collisionMeshes) {
        meshBounds.setFromObject(mesh);
        if (crossesRoute(meshBounds)) {
            cruiseAltitude = Math.max(cruiseAltitude, meshBounds.max.y + collisionPadding);
        }
    }
    for (const bounds of flightObstacleBounds) {
        if (crossesRoute(bounds)) {
            cruiseAltitude = Math.max(cruiseAltitude, bounds.max.y + collisionEpsilon);
        }
    }
    const waypoints = [departure.clone().setY(cruiseAltitude),
        target.clone().setY(cruiseAltitude), target];
    let last = departure;
    const path = [];
    for (const point of waypoints) {
        if (last.distanceToSquared(point) < 1e-12) continue;
        if (!isClearFlightPath(last, point)) return null;
        path.push(point);
        last = point;
    }
    return path;
};

const getReturnPath = position => {
    const target = new THREE.Vector3(0, Math.max(defaultFlightAltitude, getSafeAltitudeAt(0, 0)), 0);
    if (isClearFlightPath(position, target)) return [target];

    const cruise = getClearReturnCruise(position, target);
    if (cruise) return cruise;

    // A clear climb cannot be assumed under ordinary scenery (e.g. a hangar)
    // or intentional training obstacles. Look for an exit at the current
    // altitude before climbing. Check every leg before returning a route.
    const towardBase = Math.atan2(target.z - position.z, target.x - position.x);
    const headings = [0, 1, -1, 2, -2, 3, -3, 4]
        .map(turn => towardBase + turn * Math.PI / 4);
    for (const distance of [12, 24, 48, 96, 192, 384]) {
        for (const angle of headings) {
            const exit = new THREE.Vector3(position.x + Math.cos(angle) * distance,
                position.y, position.z + Math.sin(angle) * distance);
            if (!isClearFlightPath(position, exit)) continue;
            if (isClearFlightPath(exit, target)) return [exit, target];
            const exitCruise = getClearReturnCruise(exit, target);
            if (exitCruise) return [exit, ...exitCruise];
        }
    }

    console.warn('Return to base: no clear route found; the drone is holding position');
    return [];
};

const rememberSafeDronePosition = () => {
    if (!drone || !drone.mesh || collisionEmergencyActive) return;
    if (!lastSafeDronePosition) lastSafeDronePosition = new THREE.Vector3();
    lastSafeDronePosition.copy(drone.mesh.position);
};

const finishCollisionEmergencyLanding = () => {
    drone.flying = false;
    drone.mesh.rotation.x = 0;
    drone.mesh.rotation.z = 0;
    clearInterval(drone.propellerInterval);
    drone.propellerInterval = null;
    stopDroneSound();
    collisionEmergencyActive = false;
    rememberSafeDronePosition();
    updateStatus();
    if (typeof window.finishDroneCollisionEmergency === 'function') {
        window.finishDroneCollisionEmergency();
    }
};

const triggerCollisionEmergency = () => {
    if (!drone || !drone.mesh || !drone.flying || collisionEmergencyActive) return;

    collisionEmergencyActive = true;
    cancelDroneCommands();
    if (typeof window.handleDroneCollisionEmergency === 'function') {
        window.handleDroneCollisionEmergency();
    }

    if (lastSafeDronePosition) {
        drone.mesh.position.copy(lastSafeDronePosition);
    }
    drone.mesh.rotation.x = 0;
    drone.mesh.rotation.z = 0;

    const { x, y, z } = drone.mesh.position;
    const targetAltitude = getSafeAltitudeAt(x, z, y);
    const startAltitude = Math.max(drone.mesh.position.y, targetAltitude);
    drone.mesh.position.y = startAltitude;
    drone.altitude = startAltitude;
    updateStatus();

    console.warn('Drone collision detected: program stopped and emergency landing started');
    animateProperty(
        altitude => {
            drone.mesh.position.y = altitude;
            drone.altitude = altitude;
            updateStatus();
        },
        startAltitude,
        targetAltitude,
        collisionLandingDuration,
        finishCollisionEmergencyLanding
    );
};

const setDroneFlightPosition = (x, y, z) => {
    const minAltitude = getSafeAltitudeAt(x, z, y);
    const safeY = Math.max(y, minAltitude);
    if (
        drone.flying &&
        !collisionEmergencyActive &&
        (y < minAltitude - collisionEpsilon ||
            hitsFlightObstacle(drone.mesh.position, flightPosition.set(x, safeY, z)) ||
            hitsScenery(drone.mesh.position, flightPosition))
    ) {
        triggerCollisionEmergency();
        return false;
    }

    drone.mesh.position.set(x, safeY, z);
    drone.altitude = safeY;
    rememberSafeDronePosition();
    return true;
};

const getProfilePixelRatio = () => Math.min(window.devicePixelRatio || 1, activeGraphicsProfile.pixelRatio);

const getProfileAnisotropy = () => {
    if (!renderer || !renderer.capabilities || !renderer.capabilities.getMaxAnisotropy) {
        return activeGraphicsProfile.anisotropy;
    }
    return Math.min(activeGraphicsProfile.anisotropy, renderer.capabilities.getMaxAnisotropy());
};

const applyTextureQuality = texture => {
    if (!texture || !texture.image) return;
    texture.anisotropy = getProfileAnisotropy();
    texture.needsUpdate = true;
};

const applyObjectShadowProfile = object => {
    if (!object || !object.isMesh || object.userData.noShadow) return;
    object.castShadow = activeGraphicsProfile.shadows && !object.userData.ground;
    object.receiveShadow = activeGraphicsProfile.shadows;
};

const refreshSceneGraphicsProfile = () => {
    if (!scene) return;
    scene.traverse(object => {
        applyObjectShadowProfile(object);
        if (!object.material) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => applyTextureQuality(material.map));
    });
};

const applyGraphicsProfile = profileName => {
    graphicsProfileName = graphicsProfiles[profileName] ? profileName : 'balanced';
    activeGraphicsProfile = graphicsProfiles[graphicsProfileName];
    localStorage.setItem('graphicsProfile', graphicsProfileName);

    if (renderer) {
        renderer.setPixelRatio(getProfilePixelRatio());
        renderer.shadowMap.enabled = activeGraphicsProfile.shadows;
    }
    if (directionalLight) {
        directionalLight.castShadow = activeGraphicsProfile.shadows;
        directionalLight.shadow.mapSize.set(activeGraphicsProfile.shadowMapSize, activeGraphicsProfile.shadowMapSize);
        if (directionalLight.shadow.map) {
            directionalLight.shadow.map.dispose();
            directionalLight.shadow.map = null;
        }
        directionalLight.shadow.needsUpdate = true;
    }

    if (droneGroundMarker) droneGroundMarker.visible = graphicsProfileName === 'performance';


    refreshSceneGraphicsProfile();
    if (renderer) {
        updateWebGLCanvas();
        updateDroneCameraCanvas();
    }
};

const enforceTerrainCollision = () => {
    if (!drone || !drone.mesh || !collisionMeshes.length) return;
    const position = drone.mesh.position;
    const minAltitude = drone.flying ?
        getSafeAltitudeAt(position.x, position.z, position.y) :
        getGroundHeightAt(position.x, position.z) + collisionPadding;
    if (
        drone.flying &&
        !collisionEmergencyActive &&
        (position.y < minAltitude - collisionEpsilon ||
            flightObstacleBounds.some(bounds => bounds.containsPoint(position)))
    ) {
        triggerCollisionEmergency();
        return;
    }
    if (drone.mesh.position.y < minAltitude) {
        drone.mesh.position.y = minAltitude;
        drone.altitude = minAltitude;
        updateStatus();
    }
    rememberSafeDronePosition();
};


// Drone engine audio
let audioCtx = null;
let droneBuffer = null;
let droneSource = null;
let gainNode = null;
const basePlaybackRate = 1.0;
const defaultVolume = 0.05;

let audioLoadPromise = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new(window.AudioContext || window.webkitAudioContext)();

        gainNode = audioCtx.createGain();
        gainNode.gain.value = defaultVolume;
        gainNode.connect(audioCtx.destination);

        audioLoadPromise = fetch('sounds/drone.mp3')
            .then(response => response.arrayBuffer())
            .then(arrayBuffer => audioCtx.decodeAudioData(arrayBuffer))
            .then(buffer => {
                droneBuffer = buffer;
                console.log('Drone audio loaded');
            })
            .catch(err => console.error('Unable to load drone audio:', err));
    }
}

function playDroneSound() {
    if (!audioLoadPromise) {
        console.error('Drone audio was requested before initialization');
        return;
    }
    audioLoadPromise.then(() => {
        if (!audioCtx || !droneBuffer) {
            console.error('Drone audio is not initialized or its buffer is unavailable');
            return;
        }
        if (droneSource) {
            droneSource.stop();
            droneSource.disconnect();
        }
        droneSource = audioCtx.createBufferSource();
        droneSource.buffer = droneBuffer;
        droneSource.loop = true;

        droneSource.loopStart = 0;
        droneSource.loopEnd = droneBuffer.duration;

        droneSource.playbackRate.value = basePlaybackRate;

        droneSource.connect(gainNode);
        droneSource.start();
    });
}

function stopDroneSound() {
    if (droneSource) {
        droneSource.stop();
        droneSource.disconnect();
        droneSource = null;
    }
}

function updateDroneSound(newPlaybackRate) {
    if (droneSource) {
        droneSource.playbackRate.value = newPlaybackRate;
    }
}

// Scenario loading
let scenarioLoadId = 0;

function loadScenario(file) {
    if (!file) {
        return;
    }
    const loadId = ++scenarioLoadId;
    measurementRuler.reset();

    // Preserve infrastructure objects such as the drone, lights, and sky.
    scene.children = scene.children.filter(child => child.userData.type === 'keep');
    collisionMeshes = [];
    groundMeshes = [];
    flightObstacleBounds = [];
    collectCollisionMeshes(scene);

    fetch('backgrounds/' + file)
        .then(response => {
            if (!response.ok) throw new Error(`HTTP error ${response.status}`);
            return response.json();
        })
        .then(data => {
            if (loadId !== scenarioLoadId) return;

            // Terrain
            const textureName = data.groundTexture || 'grass.jpg';
            const hillHeight = data.hillHeight || 25;

            const textureLoader = new THREE.TextureLoader();
            textureLoader.load(
                'textures/' + textureName,
                function(texture) {
                    if (loadId !== scenarioLoadId) {
                        texture.dispose();
                        return;
                    }
                    texture.wrapS = THREE.RepeatWrapping;
                    texture.wrapT = THREE.RepeatWrapping;
                    applyTextureQuality(texture);

                    const planeSize = 4100;
                    const textureSize = 1024;
                    texture.repeat.set(planeSize / textureSize, planeSize / textureSize);

                    // Dispose the previous terrain before installing the new one.
                    const oldPlanes = scene.children.filter(obj => obj.userData.ground);
                    oldPlanes.forEach(p => {
                        scene.remove(p);
                        if (p.geometry) p.geometry.dispose();
                        if (p.material) p.material.dispose();
                    });
                    collisionMeshes = [];
                    groundMeshes = [];
                    flightObstacleBounds = [];
                    collectCollisionMeshes(scene);

                    // Scenario-specific fog, with the flight-field defaults as fallback.
                    if (data.fog) {
                        const color = new THREE.Color(data.fog.color || 0x87ceeb);
                        const near = data.fog.near !== undefined ? data.fog.near : 200;
                        const far = data.fog.far !== undefined ? data.fog.far : 2500;
                        scene.fog = new THREE.Fog(color, near, far);
                        scene.background = color;
                    } else {
                        const defaultColor = new THREE.Color(0x87ceeb);
                        scene.fog = new THREE.Fog(defaultColor, 200, 2500);
                        scene.background = defaultColor;
                    }

                    // Segments provide vertices that can be displaced into rolling hills.
                    const geometry = new THREE.PlaneGeometry(planeSize, planeSize, 32, 32);

                    const vertices = geometry.vertices;
                    const radius = 500; // Keep the expanded scenery area flat around the origin.

                    for (let i = 0; i < vertices.length; i++) {
                        const v = vertices[i];
                        const distance = Math.sqrt(v.x * v.x + v.y * v.y);

                        if (distance < radius) {
                            v.z = 0;
                        } else {
                            const rx = Math.random() * (1.0 - 0.001) + 0.001;
                            const ry = Math.random() * (1.0 - 0.001) + 0.001;
                            v.z = hillHeight * Math.sin(v.x * rx) * Math.cos(v.y * ry);
                        }
                    }
                    geometry.computeFaceNormals();
                    geometry.computeVertexNormals();

                    const planeMaterial = new THREE.MeshLambertMaterial({
                        map: texture
                    });

                    const plane = new THREE.Mesh(geometry, planeMaterial);
                    plane.rotation.x = -Math.PI / 2;
                    plane.receiveShadow = activeGraphicsProfile.shadows;
                    plane.userData.type = 'keep';
                    plane.userData.ground = true;
                    scene.add(plane);
                    registerCollisionMesh(plane);
                    registerGroundMesh(plane);
                    if (drone.mesh) resetScene();
                    enforceTerrainCollision();
                },
                undefined,
                function(err) {
                    console.error('Unable to load the terrain texture:', err);
                }
            );

            // Scenario OBJ/MTL models
            if (!data.objects) return;

            data.objects.forEach(obj => {
                const mtlLoader = new THREE.MTLLoader();
                mtlLoader.setPath('models/');
                mtlLoader.load(obj.material, materials => {
                        if (loadId !== scenarioLoadId) return;
                        materials.preload();

                        const objLoader = new THREE.OBJLoader();
                        objLoader.setMaterials(materials);
                        objLoader.setPath('models/');
                        objLoader.load(obj.model, object => {
                                if (loadId !== scenarioLoadId) return;
                                object.traverse(child => {
                                    if (child.isMesh) {
                                        child.castShadow = activeGraphicsProfile.shadows;
                                        child.receiveShadow = activeGraphicsProfile.shadows;
                                        child.userData.type = 'scenario';
                                    }
                                });

                                const scale = obj.scale || 1;
                                object.scale.set(scale, scale, scale);

                                if (obj.position) {
                                    object.position.set(obj.position.x, obj.position.y, obj.position.z);
                                }

                                if (obj.rotation) {
                                    object.rotation.set(
                                        THREE.MathUtils.degToRad(obj.rotation.x || 0),
                                        THREE.MathUtils.degToRad(obj.rotation.y || 0),
                                        THREE.MathUtils.degToRad(obj.rotation.z || 0)
                                    );
                                }

                                scene.add(object);
                                object.updateMatrixWorld(true);
                                collectCollisionMeshes(object);
                            },
                            undefined,
                            err => console.warn(`Unable to load OBJ "${obj.model}":`, err));
                    },
                    undefined,
                    err => console.warn(`Unable to load MTL "${obj.material}":`, err));
            });
        })
        .catch(err => console.error('Unable to load the scenario:', err));
}

// Three.js scene and drone controller initialization
const initThree = () => {
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x87ceeb, 200, 2500);
    scene.background = new THREE.Color(0x87ceeb);
    orbitCamera = new THREE.PerspectiveCamera(75, 4 / 3, 0.1, 1000000);
    planCamera = new THREE.OrthographicCamera(-200, 200, 150, -150, 0.1, 1000000);
    planCamera.up.set(-1, 0, 0);
    camera = orbitCamera;
    camera.position.set(4, 0, 4);
    cameraAngle.x = Math.PI / 2;
    renderer = new THREE.WebGLRenderer({
        antialias: true
    });
    renderer.setPixelRatio(getProfilePixelRatio());
    renderer.shadowMap.enabled = activeGraphicsProfile.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    webglContainer.appendChild(renderer.domElement);
    droneCamera = new THREE.PerspectiveCamera(75, 4 / 3, 0.1, 1000000);
    droneCameraRenderTarget = new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter
    });
    droneCameraPreviewScene = new THREE.Scene();
    droneCameraPreviewCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    droneCameraPreviewCamera.position.z = 1;
    const droneCameraPreviewMaterial = new THREE.MeshBasicMaterial({
        map: droneCameraRenderTarget.texture,
        depthTest: false,
        depthWrite: false
    });
    droneCameraPreviewScene.add(new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        droneCameraPreviewMaterial
    ));
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    ambientLight.userData.type = 'keep';
    scene.add(ambientLight);


    directionalLight = new THREE.DirectionalLight(0xffffff, 1.0);
    directionalLight.position.set(0, 100, 0);
    directionalLight.castShadow = activeGraphicsProfile.shadows;
    directionalLight.userData.type = 'keep';
    scene.add(directionalLight);
    directionalLight.shadow.mapSize.set(activeGraphicsProfile.shadowMapSize, activeGraphicsProfile.shadowMapSize);
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 500;
    directionalLight.shadow.camera.left = -55;
    directionalLight.shadow.camera.right = 55;
    directionalLight.shadow.camera.top = 55;
    directionalLight.shadow.camera.bottom = -55;

    // Render the sky texture on the inside of a sphere around the flight area.
    const geometry = new THREE.SphereGeometry(2000, 32, 16);
    const sky_texture = new THREE.TextureLoader().load('textures/sky_campo_di_volo.png');
    const material = new THREE.MeshBasicMaterial({
        map: sky_texture,
        side: THREE.BackSide
    });
    const skySphere = new THREE.Mesh(geometry, material);
    skySphere.userData.noCollision = true;
    skySphere.userData.noShadow = true;
    skySphere.userData.type = 'keep';
    scene.add(skySphere);

    // Default ground shown before a scenario is selected.
    const textureLoader = new THREE.TextureLoader();
    textureLoader.load(
        'textures/grass.jpg',
        function(texture) {
            if (scene.children.some(child => child.userData.ground)) {
                texture.dispose();
                return;
            }
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            applyTextureQuality(texture);

            const planeSize = 4100;
            const textureSize = 256;

            texture.repeat.set(planeSize / textureSize, planeSize / textureSize);

            const planeMaterial = new THREE.MeshLambertMaterial({
                map: texture
            });

            const plane = new THREE.Mesh(new THREE.PlaneGeometry(planeSize, planeSize), planeMaterial);
            plane.rotation.x = -Math.PI / 2;
            plane.receiveShadow = activeGraphicsProfile.shadows;
            plane.userData.ground = true;
            registerCollisionMesh(plane);
            registerGroundMesh(plane);
            scene.add(plane);
        },
        undefined,
        function(err) {
            console.error('Error in texture download', err);
        }
    );

    const piattaformaLoader = new THREE.TextureLoader();
    piattaformaLoader.load(
        'textures/piattaforma.png',
        function(texture) {
            const planeMaterial = new THREE.MeshLambertMaterial({
                map: texture,
                transparent: true
            });
            const plane = new THREE.Mesh(new THREE.PlaneGeometry(16, 16, 1, 1), planeMaterial);
            plane.rotation.x = -Math.PI / 2;
            plane.position.y = launchPadHeight;
            // Composite the transparent pad before the smoke over its center.
            plane.renderOrder = -1;
            plane.userData.measureSurface = true;
            plane.receiveShadow = activeGraphicsProfile.shadows;
            registerCollisionMesh(plane);
            scene.add(plane);
            plane.userData.type = 'keep';
        },
        undefined,
        function(err) {
            console.error('Error in texture download', err);
        }
    );

    function createStlMaterial(geometry, fallbackColor) {
        if (geometry.hasColors) {
            return new THREE.MeshPhongMaterial({
                vertexColors: true,
                shininess: 30
            });
        }
        return new THREE.MeshPhongMaterial({
            color: fallbackColor,
            shininess: 30
        });
    }

    function addPropellers() {
        if (!drone.mesh) {
            console.error('Cannot attach propellers before the drone model is loaded');
            return;
        }

        const loader = new THREE.STLLoader();
        loader.load('models/elica.stl', (propellerGeometry) => {
            propellerGeometry.translate(0, -8, 0);
            const propellerMaterial = createStlMaterial(propellerGeometry, 0xFF0000);

            const positions = [{
                x: -580,
                z: -620
            }, {
                x: -580,
                z: 620
            }, {
                x: 600,
                z: -620
            }, {
                x: 600,
                z: 620
            }];

            drone.propellers = [];

            positions.forEach((pos, index) => {
                const propeller = new THREE.Mesh(propellerGeometry, propellerMaterial);
                propeller.position.set(pos.x, 200.0, pos.z);
                propeller.userData.noCollision = true;
                propeller.castShadow = activeGraphicsProfile.shadows;

                drone.mesh.add(propeller);
                drone.propellers.push(propeller);
            });
        });
    }

    var object;
    const loader = new THREE.STLLoader();
    loader.load('models/drone.stl', (geometry) => {
        geometry.computeVertexNormals();
        const material = createStlMaterial(geometry, 0x404040);
        const object = new THREE.Mesh(geometry, material);
        object.scale.set(0.005, 0.005, 0.005);
        object.position.set(0, 1.4, 0);
        object.castShadow = activeGraphicsProfile.shadows;
        scene.add(object);

        drone.mesh = object;
        drone.mesh.userData.noCollision = true;
        drone.mesh.userData.type = 'keep';
        addPropellers();
        createDroneGuides();
        resetScene();
    });

    // Generated Blockly programs call this controller. Each asynchronous method
    // enters the shared command queue so only one physical action runs at a time.
    drone = {
        mesh: object,
        propellers: [],
        flying: false,
        altitude: 1.5,
        direction: 0,
        smoke: 0,
        speed: 1.0,
        takePhoto(callback) {
            return addCommand(next => {
                downloadDronePhoto()
                    .catch(error => console.error('Unable to take the drone photo:', error))
                    .finally(() => {
                        next();
                        if (callback) callback();
                    });
            });
        },
        startRecording(callback) {
            return addCommand(next => {
                Promise.resolve()
                    .then(startDroneVideoRecording)
                    .catch(error => console.error('Unable to start the drone recording:', error))
                    .finally(() => {
                        next();
                        if (callback) callback();
                    });
            });
        },
        saveRecording(callback) {
            return addCommand(next => {
                stopAndDownloadDroneVideo()
                    .catch(error => console.error('Unable to save the drone recording:', error))
                    .finally(() => {
                        next();
                        if (callback) callback();
                    });
            });
        },
        takeOff(callback) {
            if (!this.flying) {
                return addCommand(next => {
                    this.flying = true;
                    if (this.smoke) startLaunchPadSmoke(this.mesh.position);
                    playDroneSound();
                    const startAltitude = this.altitude;
                    this.propellerInterval = setInterval(
                        () => {
                            if (this.propellers) {
                                this.propellers.forEach(
                                    prop => {
                                        prop.rotation.y += 2.00;
                                    }
                                );
                            }
                        }, 16
                    );
                    animateProperty(
                        val => {
                            if (setDroneFlightPosition(
                                this.mesh.position.x,
                                val,
                                this.mesh.position.z
                            )) {
                                updateStatus();
                            }
                        },
                        startAltitude,
                        Math.max(
                            defaultFlightAltitude,
                            getSafeAltitudeAt(this.mesh.position.x, this.mesh.position.z, startAltitude)
                        ),
                        500,
                        () => {
                            updateStatus();
                            next();
                            if (callback) callback();
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        land(callback) {
            if (this.flying) {
                return addCommand(
                    next => {
                        const startAltitude = this.altitude;
                        const targetAltitude = getSafeAltitudeAt(this.mesh.position.x, this.mesh.position.z, startAltitude);
                        animateProperty(
                            val => {
                                const clampedAltitude = Math.max(val, targetAltitude);
                                this.mesh.position.y = clampedAltitude;
                                this.altitude = clampedAltitude;
                                updateStatus();
                            },
                            startAltitude, targetAltitude, 1000,
                            () => {
                                this.flying = false;
                                clearInterval(this.propellerInterval);
                                stopDroneSound();
                                updateStatus();
                                next();
                                if (callback) callback();
                            }
                        );
                    }
                );
            } else if (callback) callback();
            return Promise.resolve();
        },
        setAltitude(value, callback) {
            value = getNumber(value, this.altitude);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    const startAltitude = this.altitude;
                    const targetAltitude = value;
                    animateProperty(
                        val => {
                            if (setDroneFlightPosition(
                                this.mesh.position.x,
                                val,
                                this.mesh.position.z
                            )) {
                                updateStatus();
                            }
                        },
                        startAltitude, targetAltitude, Math.abs(targetAltitude - startAltitude) * 50,
                        () => {
                            updateDroneSound(basePlaybackRate);
                            next();
                            if (callback) callback();
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        changeAltitude(value, callback) {
            value = getNumber(value);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    const startAltitude = this.altitude;
                    const targetAltitude = startAltitude + value;
                    animateProperty(
                        val => {
                            if (setDroneFlightPosition(
                                this.mesh.position.x,
                                val,
                                this.mesh.position.z
                            )) {
                                updateStatus();
                            }
                        },
                        startAltitude, targetAltitude, Math.abs(targetAltitude - startAltitude) * 50,
                        () => {
                            updateDroneSound(basePlaybackRate);
                            next();
                            if (callback) callback();
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        setAngle(angle, callback) {
            angle = getNumber(angle);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);

                    const normalizedTarget = ((angle % 360) + 360) % 360;
                    const normalizedCurrent = ((-this.direction % 360) + 360) % 360;

                    let delta = normalizedTarget - normalizedCurrent;

                    if (delta > 180) delta -= 360;
                    if (delta < -180) delta += 360;

                    const startDirection = this.direction;
                    const targetDirection = normalizeDegrees(-normalizedTarget);

                    if (Math.abs(delta) < 0.05) {
                        this.direction = targetDirection;
                        this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                        updateDroneSound(basePlaybackRate);
                        updateStatus();
                        next();
                        if (callback) callback();
                        return;
                    }

                    animateProperty(
                        val => {
                            this.direction = startDirection - delta * val;
                            this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                            updateStatus();
                        },
                        0, 1, 500,
                        () => {
                            this.direction = targetDirection;
                            this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                            updateDroneSound(basePlaybackRate);
                            updateStatus();
                            next();
                            if (callback) callback();
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        changeAngle(angle, callback) {
            angle = getNumber(angle);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    const startDir = this.direction;
                    animateProperty(
                        val => {
                            let newDirection = startDir - angle * val;
                            this.direction = ((newDirection % 360) + 360) % 360;
                            this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                            updateStatus();
                        },
                        0, 1, 500,
                        () => {
                            updateDroneSound(basePlaybackRate);
                            next();
                            if (callback) callback();
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        slide(distance, callback) {
            distance = getNumber(distance);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    if (distance === 0) {
                        updateDroneSound(basePlaybackRate);
                        next();
                        if (callback) callback();
                        return;
                    }
                    const startX = this.mesh.position.x;
                    const startZ = this.mesh.position.z;
                    const rad = THREE.MathUtils.degToRad(this.direction);
                    this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                    animateProperty(
                        val => {
                            this.mesh.rotation.x = THREE.MathUtils.degToRad(-10 * Math.sign(distance)) * val;
                        },
                        0, 1, 100,
                        () => {
                            animateProperty(
                                val => {
                                    const currentX = startX - Math.sin(rad) * distance * val;
                                    const currentZ = startZ - Math.cos(rad) * distance * val;
                                    if (setDroneFlightPosition(currentX, this.altitude, currentZ)) {
                                        updateStatus();
                                    }
                                },
                                0, 1, Math.abs(distance) * 50,
                                () => {
                                    animateProperty(
                                        val => {
                                            this.mesh.rotation.x = THREE.MathUtils.degToRad(20 * Math.sign(distance)) * val;
                                        },
                                        0, 1, 100,
                                        () => {
                                            updateDroneSound(basePlaybackRate);
                                            animateProperty(
                                                val => {
                                                    this.mesh.rotation.x = THREE.MathUtils.degToRad(-10 * Math.sign(distance)) * (1 - val);
                                                },
                                                0, 1, 100,
                                                () => {
                                                    next();
                                                    if (callback) callback();
                                                }
                                            );
                                        }
                                    );
                                }
                            );
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        walk(distance, callback) {
            distance = getNumber(distance);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    const startX = this.mesh.position.x;
                    const startZ = this.mesh.position.z;
                    const rad = THREE.MathUtils.degToRad(this.direction - 90);
                    this.speed = Math.min(Math.max(getNumber(this.speed, 1.0), 0.0), 10.0);
                    if (distance === 0 || this.speed === 0) {
                        updateDroneSound(basePlaybackRate);
                        next();
                        if (callback) callback();
                        return;
                    }
                    animateProperty(
                        val => {
                            this.mesh.rotation.z = THREE.MathUtils.degToRad(10 * Math.sign(distance)) * val;
                        },
                        0, 1, 100,
                        () => {
                            animateProperty(
                                val => {
                                    const currentX = startX + Math.sin(rad) * distance * val;
                                    const currentZ = startZ + Math.cos(rad) * distance * val;
                                    if (setDroneFlightPosition(currentX, this.altitude, currentZ)) {
                                        updateStatus();
                                    }
                                },
                                0, 1, Math.abs(distance) * 50 / this.speed,
                                () => {
                                    animateProperty(
                                        val => {
                                            this.mesh.rotation.z = THREE.MathUtils.degToRad(-20 * Math.sign(distance)) * val;
                                        },
                                        0, 1, 100,
                                        () => {
                                            updateDroneSound(basePlaybackRate);
                                            animateProperty(
                                                val => {
                                                    this.mesh.rotation.z = THREE.MathUtils.degToRad(10 * Math.sign(distance)) * (1 - val);
                                                },
                                                0, 1, 100,
                                                () => {
                                                    next();
                                                    if (callback) callback();
                                                }
                                            );
                                        }
                                    );
                                }
                            );
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        walkClimbing(distance, climb, callback) {
            distance = getNumber(distance);
            climb = getNumber(climb);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);
                    const startX = this.mesh.position.x;
                    const startY = this.altitude;
                    const startZ = this.mesh.position.z;
                    const rad = THREE.MathUtils.degToRad(this.direction - 90);
                    const targetX = startX + Math.sin(rad) * distance;
                    const targetZ = startZ + Math.cos(rad) * distance;
                    const targetY = startY + climb;
                    const deltaX = targetX - startX;
                    const deltaY = targetY - startY;
                    const deltaZ = targetZ - startZ;
                    const moveDistance = Math.sqrt(deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ);
                    const leanAngle = distance === 0 ? 0 : 10 * Math.sign(distance);
                    this.speed = Math.min(Math.max(getNumber(this.speed, 1.0), 0.0), 10.0);
                    if (moveDistance === 0 || this.speed === 0) {
                        updateDroneSound(basePlaybackRate);
                        next();
                        if (callback) callback();
                        return;
                    }
                    this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                    animateProperty(
                        val => {
                            this.mesh.rotation.z = THREE.MathUtils.degToRad(leanAngle) * val;
                        },
                        0, 1, 100,
                        () => {
                            animateProperty(
                                val => {
                                    const currentX = startX + deltaX * val;
                                    const currentZ = startZ + deltaZ * val;
                                    const currentY = startY + deltaY * val;
                                    if (setDroneFlightPosition(currentX, currentY, currentZ)) {
                                        updateStatus();
                                    }
                                },
                                0, 1, moveDistance * 50 / this.speed,
                                () => {
                                    if (!setDroneFlightPosition(targetX, targetY, targetZ)) {
                                        return;
                                    }
                                    animateProperty(
                                        val => {
                                            this.mesh.rotation.z = THREE.MathUtils.degToRad(-2 * leanAngle) * val;
                                        },
                                        0, 1, 100,
                                        () => {
                                            updateDroneSound(basePlaybackRate);
                                            animateProperty(
                                                val => {
                                                    this.mesh.rotation.z = THREE.MathUtils.degToRad(leanAngle) * (1 - val);
                                                },
                                                0, 1, 100,
                                                () => {
                                                    this.mesh.rotation.z = 0;
                                                    updateStatus();
                                                    next();
                                                    if (callback) callback();
                                                }
                                            );
                                        }
                                    );
                                }
                            );
                        }
                    );
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        goTo(x, y, z, callback) {
            x = getNumber(x);
            y = getNumber(y, this.altitude);
            z = getNumber(z);
            return this.moveToInternal(-z, y, -x, callback, false);
        },
        moveBy(x, y, z, callback) {
            x = getNumber(x);
            y = getNumber(y);
            z = getNumber(z);
            const offset = resolveRelativeOffset(x, y, z, this.direction);
            return this.moveToInternal(
                this.mesh.position.x + offset.x,
                this.altitude + offset.y,
                this.mesh.position.z + offset.z,
                callback,
                false
            );
        },
        curveAbs(x, y, z, xd, yd, zd, callback) {
            x = getNumber(x);
            y = getNumber(y, this.altitude);
            z = getNumber(z);
            xd = getNumber(xd);
            yd = getNumber(yd, this.altitude);
            zd = getNumber(zd);
            return this.curveToInternal(-z, y, -x, -zd, yd, -xd, callback);
        },
        curve(x, y, z, xd, yd, zd, callback) {
            x = getNumber(x);
            y = getNumber(y);
            z = getNumber(z);
            xd = getNumber(xd);
            yd = getNumber(yd);
            zd = getNumber(zd);
            return this.curveToInternal(x, y, z, xd, yd, zd, callback, true);
        },
        returnToBase(callback) {
            return this.moveAlongPath(() => getReturnPath(this.mesh.position), callback);
        },
        curveToInternal(viaX, viaY, viaZ, targetX, targetY, targetZ, callback, useRelativeOffsets = false) {
            viaX = getNumber(viaX, this.mesh.position.x);
            viaY = getNumber(viaY, this.altitude);
            viaZ = getNumber(viaZ, this.mesh.position.z);
            targetX = getNumber(targetX, this.mesh.position.x);
            targetY = getNumber(targetY, this.altitude);
            targetZ = getNumber(targetZ, this.mesh.position.z);
            if (this.flying) {
                return addCommand(next => {
                    updateDroneSound(basePlaybackRate + 1.0);

                    const startPoint = new THREE.Vector3(this.mesh.position.x, this.altitude, this.mesh.position.z);
                    const viaOffset = useRelativeOffsets ?
                        resolveRelativeOffset(viaX, viaY, viaZ, this.direction) :
                        null;
                    const targetOffset = useRelativeOffsets ?
                        resolveRelativeOffset(targetX, targetY, targetZ, this.direction) :
                        null;
                    const resolvedViaX = useRelativeOffsets ? startPoint.x + viaOffset.x : viaX;
                    const resolvedViaY = useRelativeOffsets ? startPoint.y + viaOffset.y : viaY;
                    const resolvedViaZ = useRelativeOffsets ? startPoint.z + viaOffset.z : viaZ;
                    const resolvedTargetX = useRelativeOffsets ? resolvedViaX + targetOffset.x : targetX;
                    const resolvedTargetY = useRelativeOffsets ? resolvedViaY + targetOffset.y : targetY;
                    const resolvedTargetZ = useRelativeOffsets ? resolvedViaZ + targetOffset.z : targetZ;
                    const viaPoint = new THREE.Vector3(
                        resolvedViaX,
                        resolvedViaY,
                        resolvedViaZ
                    );
                    const targetPoint = new THREE.Vector3(
                        resolvedTargetX,
                        resolvedTargetY,
                        resolvedTargetZ
                    );
                    const computeInterpolatingControls = () => {
                        // Convert a quadratic Bezier passing through viaPoint into an
                        // equivalent cubic. The fallback depends only on coordinates,
                        // so changing the drone heading cannot reshape the path.
                        const quadraticControl = viaPoint.clone()
                            .multiplyScalar(2)
                            .sub(startPoint.clone().add(targetPoint).multiplyScalar(0.5));
                        const controlPoint1 = startPoint.clone().add(
                            quadraticControl.clone().sub(startPoint).multiplyScalar(2 / 3)
                        );
                        const controlPoint2 = targetPoint.clone().add(
                            quadraticControl.clone().sub(targetPoint).multiplyScalar(2 / 3)
                        );
                        return {
                            controlPoint1,
                            controlPoint2
                        };
                    };
                    const arcControls = computeArcControls(startPoint, viaPoint, targetPoint);
                    const controls = arcControls || computeInterpolatingControls();
                    const controlPoint1 = controls.controlPoint1;
                    const controlPoint2 = controls.controlPoint2;
                    const curvePath = new THREE.CubicBezierCurve3(startPoint, controlPoint1, controlPoint2, targetPoint);
                    const distance = curvePath.getLength();
                    const horizontalDistance = Math.max(
                        Math.hypot(viaPoint.x - startPoint.x, viaPoint.z - startPoint.z),
                        Math.hypot(targetPoint.x - viaPoint.x, targetPoint.z - viaPoint.z),
                        Math.hypot(targetPoint.x - startPoint.x, targetPoint.z - startPoint.z)
                    );

                    this.speed = Math.min(Math.max(getNumber(this.speed, 1.0), 0.0), 10.0);
                    if (distance === 0 || this.speed === 0) {
                        updateDroneSound(basePlaybackRate);
                        next();
                        if (callback) callback();
                        return;
                    }

                    const moveDuration = distance * 50 / this.speed;
                    const leanAngle = horizontalDistance > 0 ? 10 : 0;
                    const leanTransition = Math.min(100 / moveDuration, 0.5);

                    const move = () => {
                        animateProperty(
                            val => {
                                const leanProgress = Math.min(
                                    val / leanTransition,
                                    (1 - val) / leanTransition,
                                    1
                                );
                                this.mesh.rotation.z = THREE.MathUtils.degToRad(leanAngle * leanProgress);
                                const currentPoint = curvePath.getPoint(val);
                                if (setDroneFlightPosition(
                                    currentPoint.x,
                                    currentPoint.y,
                                    currentPoint.z
                                )) {
                                    updateStatus();
                                }
                            },
                            0, 1, moveDuration,
                            () => {
                                if (!setDroneFlightPosition(
                                    targetPoint.x,
                                    targetPoint.y,
                                    targetPoint.z
                                )) {
                                    return;
                                }
                                this.mesh.rotation.z = 0;
                                updateDroneSound(basePlaybackRate);
                                updateStatus();
                                next();
                                if (callback) callback();
                            }
                        );
                    };

                    move();
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        moveToInternal(targetX, targetY, targetZ, callback, updateDirection = true) {
            return this.moveAlongPath(() => [new THREE.Vector3(
                getNumber(targetX, this.mesh.position.x),
                getNumber(targetY, this.altitude),
                getNumber(targetZ, this.mesh.position.z)
            )], callback, updateDirection);
        },
        moveAlongPath(getPath, callback, updateDirection = true) {
            if (this.flying) {
                return addCommand(next => {
                    const path = getPath();
                    updateDroneSound(basePlaybackRate + 1.0);
                    this.speed = Math.min(Math.max(getNumber(this.speed, 1.0), 0.0), 10.0);
                    const advance = () => {
                        const target = path.shift();
                        if (target && this.speed > 0) {
                            this.animateFlightLeg(target, updateDirection, advance);
                            return;
                        }
                        updateDroneSound(basePlaybackRate);
                        next();
                        if (callback) callback();
                    };
                    advance();
                });
            } else if (callback) callback();
            return Promise.resolve();
        },
        animateFlightLeg(target, updateDirection, complete) {
            const { x: targetX, y: targetY, z: targetZ } = target;
            const startX = this.mesh.position.x;
            const startY = this.altitude;
            const startZ = this.mesh.position.z;
            const deltaX = targetX - startX;
            const deltaY = targetY - startY;
            const deltaZ = targetZ - startZ;
            const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ);
            const horizontalDistance = Math.sqrt(deltaX * deltaX + deltaZ * deltaZ);

            if (distance === 0) {
                complete();
                return;
            }

            const startDirection = normalizeDegrees(this.direction);
            const targetDirection = updateDirection && horizontalDistance > 0 ?
                normalizeDegrees(THREE.MathUtils.radToDeg(Math.atan2(deltaX, deltaZ)) + 90) :
                startDirection;
            const yawDelta = getShortestAngleDelta(startDirection, targetDirection);
            const moveDuration = distance * 50 / this.speed;
            const leanAngle = horizontalDistance > 0 ? 10 : 0;

            const move = () => {
                animateProperty(
                    val => {
                        this.mesh.rotation.z = THREE.MathUtils.degToRad(leanAngle * val);
                    },
                    0, 1, 100,
                    () => {
                        animateProperty(
                            val => {
                                const currentX = startX + deltaX * val;
                                const currentZ = startZ + deltaZ * val;
                                const currentY = startY + deltaY * val;
                                if (setDroneFlightPosition(currentX, currentY, currentZ)) {
                                    updateStatus();
                                }
                            },
                            0, 1, moveDuration,
                            () => {
                                if (!setDroneFlightPosition(targetX, targetY, targetZ)) {
                                    return;
                                }
                                animateProperty(
                                    val => {
                                        this.mesh.rotation.z = THREE.MathUtils.degToRad(leanAngle * (1 - val));
                                    },
                                    0, 1, 100,
                                    () => {
                                        if (updateDirection) {
                                            this.direction = targetDirection;
                                            this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                                        }
                                        this.mesh.rotation.z = 0;
                                        updateStatus();
                                        complete();
                                    }
                                );
                            }
                        );
                    }
                );
            };

            if (updateDirection && horizontalDistance > 0) {
                animateProperty(
                    val => {
                        this.direction = normalizeDegrees(startDirection + yawDelta * val);
                        this.mesh.rotation.y = THREE.MathUtils.degToRad(this.direction);
                        updateStatus();
                    },
                    0, 1, 250,
                    move
                );
            } else {
                move();
            }
        }
    };
    setupStatusInputs();
};

// Display-only smoke: soft red puffs in one instanced draw, in both cameras.
const MAX_SMOKE_POINTS = 30000;
const SMOKE_SPACING = 0.55;
const smokePositions = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SMOKE_POINTS * 3), 3);
smokePositions.setUsage(THREE.DynamicDrawUsage);
const smokeQuad = new THREE.PlaneBufferGeometry(2, 2);
const smokeGeometry = new THREE.InstancedBufferGeometry();
smokeGeometry.index = smokeQuad.index;
smokeGeometry.setAttribute('position', smokeQuad.attributes.position);
smokeGeometry.setAttribute('puffCenter', smokePositions);
smokeGeometry.instanceCount = 0;
const smokeMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
        attribute vec3 puffCenter;
        varying vec2 cloudUV;
        varying float seed;
        void main() {
            cloudUV = position.xy;
            seed = fract(sin(dot(puffCenter, vec3(12.9898, 41.473, 78.233))) * 43758.5453);
            vec4 center = modelViewMatrix * vec4(puffCenter, 1.0);
            center.xy += position.xy * (vec2(4.0, 4.4) / 3.0) * (0.82 + seed * 0.30);
            gl_Position = projectionMatrix * center;
        }`,
    fragmentShader: `
        varying vec2 cloudUV;
        varying float seed;
        void main() {
            vec2 uv = cloudUV;
            float mottle = sin(uv.x * 13.0 + uv.y * 8.0 + seed * 15.0) *
                           sin(uv.x * 4.0 - uv.y * 14.0 - seed * 9.0);
            float r = length(uv) + 0.11 * mottle;
            float density = (1.0 - smoothstep(0.24, 0.97, r)) * (0.49 + 0.17 * mottle);
            vec3 red = mix(vec3(0.76, 0.015, 0.04), vec3(1.0, 0.19, 0.15), 0.50 + 0.50 * mottle);
            gl_FragColor = vec4(red, density);
        }`
});
let smokeCloud = null;
let lastSmokeSample = null;
let smokeCount = 0;
const smokePoint = new THREE.Vector3();
const smokeBetween = new THREE.Vector3();

function clearSmokeTrail() {
    if (smokeCloud) {
        scene.remove(smokeCloud);
        smokeCloud = null;
    }
    smokeCount = 0;
    lastSmokeSample = null;
    lastSmokeTime = 0;
    smokeGeometry.instanceCount = 0;
}

function startLaunchPadSmoke(position) {
    // Anchor a launch from the center of the pad before the first rendered frame.
    // Taking off elsewhere or enabling smoke in midair keeps the normal emitter.
    if (Math.hypot(position.x, position.z) > 0.05) return;
    lastSmokeSample = null;
    smokePoint.set(0, launchPadHeight + 0.05, 0);
    recordSmokeSample(performance.now());
}

function addSmokePoint(position) {
    if (smokeCount >= MAX_SMOKE_POINTS) return;
    const now = performance.now();
    if (now - lastSmokeTime < activeGraphicsProfile.smokeInterval) return;

    smokePoint.copy(position);
    smokePoint.y = Math.max(smokePoint.y - 0.25, getGroundHeightAt(smokePoint.x, smokePoint.z) + 0.2);
    recordSmokeSample(now);
}

function recordSmokeSample(now) {
    if (smokeCount >= MAX_SMOKE_POINTS) return;
    const distance = lastSmokeSample ? lastSmokeSample.distanceTo(smokePoint) : 0;
    if (lastSmokeSample && distance < SMOKE_SPACING) return;

    const start = smokeCount;
    const steps = Math.min(64, Math.max(1, Math.ceil(distance / SMOKE_SPACING)), MAX_SMOKE_POINTS - start);
    for (let i = 1; i <= steps; i++) {
        const p = lastSmokeSample ? smokeBetween.lerpVectors(lastSmokeSample, smokePoint, i / steps) : smokePoint;
        smokePositions.setXYZ(smokeCount++, p.x, p.y, p.z);
    }
    lastSmokeTime = now;
    if (!lastSmokeSample) lastSmokeSample = new THREE.Vector3();
    lastSmokeSample.copy(smokePoint);
    // Include any writes waiting for a GPU upload (for example during an offscreen render).
    const range = smokePositions.updateRange;
    range.offset = range.count < 0 ? start * 3 : Math.min(range.offset, start * 3);
    range.count = smokeCount * 3 - range.offset;
    smokePositions.needsUpdate = true;
    smokeGeometry.instanceCount = smokeCount;

    if (!smokeCloud) {
        smokeCloud = new THREE.Mesh(smokeGeometry, smokeMaterial);
        smokeCloud.frustumCulled = false;
        smokeCloud.userData.type = 'keep';
        smokeCloud.userData.noCollision = true;
        smokeCloud.userData.noShadow = true;
        scene.add(smokeCloud);
    }
}

function createDroneGuides() {
    if (droneGroundMarker) return;

    const markerGeometry = new THREE.RingGeometry(1.8, 2.05, 48);
    const markerMaterial = new THREE.MeshBasicMaterial({
        color: 0x00aaff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false
    });
    droneGroundMarker = new THREE.Mesh(markerGeometry, markerMaterial);
    droneGroundMarker.rotation.x = -Math.PI / 2;
    droneGroundMarker.userData.type = 'keep';
    droneGroundMarker.userData.noCollision = true;
    droneGroundMarker.userData.noShadow = true;
    scene.add(droneGroundMarker);


}

function updateDroneGuides() {
    if (!droneGroundMarker || !drone || !drone.mesh) return;
    const visible = graphicsProfileName === 'performance';
    droneGroundMarker.visible = visible;

    if (!visible) return;

    const x = drone.mesh.position.x;
    const z = drone.mesh.position.z;
    const groundY = getGroundHeightAt(x, z) + 0.05;

    droneGroundMarker.position.set(x, groundY, z);
}

const updateDroneCameraPose = () => {
    if (!drone || !drone.mesh || !droneCamera) return;

    // Mount the secondary camera just beyond the drone nose. Local-space
    // points make the view follow yaw, pitch, and roll during every maneuver.
    drone.mesh.updateMatrixWorld(true);
    const droneCameraPosition = drone.mesh.localToWorld(new THREE.Vector3(-700, -20, 0));
    const droneCameraTarget = drone.mesh.localToWorld(new THREE.Vector3(-1700, -20, 0));
    const droneCameraUp = drone.mesh.localToWorld(new THREE.Vector3(-700, 980, 0))
        .sub(droneCameraPosition)
        .normalize();
    droneCamera.position.copy(droneCameraPosition);
    droneCamera.up.copy(droneCameraUp);
    droneCamera.lookAt(droneCameraTarget);
};

const renderDroneCameraToTarget = () => {
    renderer.setRenderTarget(droneCameraRenderTarget);
    renderer.setScissorTest(false);
    renderer.setViewport(
        0,
        0,
        droneCameraRenderTarget.width,
        droneCameraRenderTarget.height
    );
    renderer.render(scene, droneCamera);
};

const canvasToPngBlob = canvas => new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
        if (blob) {
            resolve(blob);
        } else {
            reject(new Error('The browser could not encode the camera frame as PNG'));
        }
    }, 'image/png');
});

const downloadBlob = async (blob, filePrefix, extension) => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `${filePrefix}-${timestamp}.${extension}`;
    if (
        typeof window.saveMediaBlobToSelectedDirectory === 'function' &&
        await window.saveMediaBlobToSelectedDirectory(blob, fileName)
    ) {
        return;
    }

    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
};

const downloadDronePhoto = async () => {
    if (!renderer || !droneCamera || !droneCameraRenderTarget) {
        throw new Error('The drone camera is not initialized');
    }

    updateDroneCameraPose();

    const previousTargetWidth = droneCameraRenderTarget.width;
    const previousTargetHeight = droneCameraRenderTarget.height;
    const photoWidth = Math.max(1, renderer.domElement.width);
    const photoHeight = Math.max(1, renderer.domElement.height);
    const pixels = new Uint8Array(photoWidth * photoHeight * 4);

    try {
        droneCamera.aspect = photoWidth / photoHeight;
        droneCamera.updateProjectionMatrix();
        droneCameraRenderTarget.setSize(photoWidth, photoHeight);
        renderDroneCameraToTarget();
        renderer.readRenderTargetPixels(
            droneCameraRenderTarget,
            0,
            0,
            photoWidth,
            photoHeight,
            pixels
        );
    } finally {
        renderer.setRenderTarget(null);
        renderer.setScissorTest(false);
        renderer.setViewport(
            0,
            0,
            renderer.domElement.clientWidth,
            renderer.domElement.clientHeight
        );
        droneCameraRenderTarget.setSize(previousTargetWidth, previousTargetHeight);

        const previewWidth = droneCameraPanel.clientWidth;
        const previewHeight = droneCameraPanel.clientHeight;
        droneCamera.aspect = previewWidth && previewHeight ? previewWidth / previewHeight : 4 / 3;
        droneCamera.updateProjectionMatrix();
    }

    // WebGL pixels start at the bottom-left; PNG rows start at the top-left.
    const canvas = document.createElement('canvas');
    canvas.width = photoWidth;
    canvas.height = photoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A 2D canvas is unavailable for the camera photo');
    const imageData = context.createImageData(photoWidth, photoHeight);
    const rowLength = photoWidth * 4;
    for (let row = 0; row < photoHeight; row++) {
        const sourceStart = (photoHeight - row - 1) * rowLength;
        imageData.data.set(
            pixels.subarray(sourceStart, sourceStart + rowLength),
            row * rowLength
        );
    }
    context.putImageData(imageData, 0, 0);

    const blob = await canvasToPngBlob(canvas);
    await downloadBlob(blob, 'drone-photo', 'png');
};

const getSupportedDroneVideoMimeType = () => {
    if (!window.MediaRecorder) {
        throw new Error('This browser does not support video recording');
    }

    const mimeTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4'
    ];
    if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
    return mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || '';
};

const copyDroneCameraFrameToVideo = (force = false) => {
    const recording = droneVideoRecording;
    if (!recording) return;

    const now = performance.now();
    if (!force && now - recording.lastFrameTime < 1000 / droneVideoFrameRate) return;

    renderer.readRenderTargetPixels(
        droneCameraRenderTarget,
        0,
        0,
        recording.width,
        recording.height,
        recording.pixels
    );

    const rowLength = recording.width * 4;
    for (let row = 0; row < recording.height; row++) {
        const sourceStart = (recording.height - row - 1) * rowLength;
        recording.imageData.data.set(
            recording.pixels.subarray(sourceStart, sourceStart + rowLength),
            row * rowLength
        );
    }
    recording.context.putImageData(recording.imageData, 0, 0);
    recording.lastFrameTime = now;
};

const startDroneVideoRecording = () => {
    if (droneVideoRecording) {
        console.warn('The drone camera is already recording');
        return;
    }
    if (!HTMLCanvasElement.prototype.captureStream) {
        throw new Error('This browser cannot record a canvas stream');
    }

    const mimeType = getSupportedDroneVideoMimeType();
    const availableWidth = Math.min(renderer.domElement.width, 960);
    const videoWidth = Math.max(8, Math.floor(availableWidth / 8) * 8);
    const videoHeight = videoWidth * 3 / 4;
    const canvas = document.createElement('canvas');
    canvas.width = videoWidth;
    canvas.height = videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A 2D canvas is unavailable for the drone video');

    const recording = {
        width: videoWidth,
        height: videoHeight,
        canvas,
        context,
        imageData: context.createImageData(videoWidth, videoHeight),
        pixels: new Uint8Array(videoWidth * videoHeight * 4),
        chunks: [],
        lastFrameTime: -Infinity,
        stream: null,
        recorder: null
    };

    try {
        droneVideoRecording = recording;
        droneCameraRenderTarget.setSize(videoWidth, videoHeight);
        droneCamera.aspect = videoWidth / videoHeight;
        droneCamera.updateProjectionMatrix();
        updateDroneCameraPose();
        renderDroneCameraToTarget();
        copyDroneCameraFrameToVideo(true);
        renderer.setRenderTarget(null);

        recording.stream = canvas.captureStream(droneVideoFrameRate);
        const recorderOptions = mimeType ? {
            mimeType,
            videoBitsPerSecond: 2500000
        } : {
            videoBitsPerSecond: 2500000
        };
        recording.recorder = new MediaRecorder(recording.stream, recorderOptions);
        recording.recorder.addEventListener('dataavailable', event => {
            if (event.data && event.data.size) recording.chunks.push(event.data);
        });
        recording.recorder.start(250);
    } catch (error) {
        droneVideoRecording = null;
        if (recording.stream) {
            recording.stream.getTracks().forEach(track => track.stop());
        }
        renderer.setRenderTarget(null);
        updateDroneCameraCanvas();
        throw error;
    }
};

const stopAndDownloadDroneVideo = () => {
    const recording = droneVideoRecording;
    if (!recording) {
        console.warn('No drone camera recording is active');
        return Promise.resolve();
    }

    droneVideoRecording = null;
    updateDroneCameraCanvas();

    return new Promise((resolve, reject) => {
        const stopTracks = () => {
            if (recording.stream) {
                recording.stream.getTracks().forEach(track => track.stop());
            }
        };
        recording.recorder.addEventListener('error', event => {
            stopTracks();
            reject(event.error || new Error('The browser could not encode the drone video'));
        }, {
            once: true
        });
        recording.recorder.addEventListener('stop', async () => {
            stopTracks();
            try {
                const mimeType = recording.recorder.mimeType || 'video/webm';
                const blob = new Blob(recording.chunks, {
                    type: mimeType
                });
                if (!blob.size) throw new Error('The drone video is empty');
                const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';
                await downloadBlob(blob, 'drone-video', extension);
                resolve();
            } catch (error) {
                reject(error);
            }
        }, {
            once: true
        });

        if (recording.recorder.state === 'inactive') {
            stopTracks();
            reject(new Error('The drone video recorder stopped unexpectedly'));
        } else {
            recording.recorder.stop();
        }
    });
};

const cancelDroneVideoRecording = () => {
    const recording = droneVideoRecording;
    if (!recording) return;

    droneVideoRecording = null;
    if (recording.recorder && recording.recorder.state !== 'inactive') {
        recording.recorder.stop();
    }
    if (recording.stream) {
        recording.stream.getTracks().forEach(track => track.stop());
    }
    updateDroneCameraCanvas();
};


// Main viewer presets; the on-board camera is independent.
const updateMainCameraPose = () => {
    if (!camera || !drone || !drone.mesh) return;
    if (camera === planCamera) {
        const halfWidth = planViewRadius * orbitCamera.aspect;
        camera.left = -halfWidth;
        camera.right = halfWidth;
        camera.top = planViewRadius;
        camera.bottom = -planViewRadius;
        camera.updateProjectionMatrix();
        camera.position.copy(drone.mesh.position);
        camera.position.y += 1000;
    } else {
        const offset = cameraOffset.clone();
        const spherical = new THREE.Spherical().setFromVector3(offset);
        spherical.theta += cameraAngle.x;
        spherical.phi += cameraAngle.y;
        spherical.phi = Math.max(THREE.MathUtils.degToRad(10), Math.min(THREE.MathUtils.degToRad(85), spherical.phi));
        offset.setFromSpherical(spherical);
        camera.position.copy(drone.mesh.position).add(offset);
    }
    camera.lookAt(drone.mesh.position);
    camera.updateMatrixWorld(true);
};

// 1 = default orbit, 2 = plan, 3–6 = four cardinal side views.
const setCameraView = preset => {
    if (!orbitCamera || !planCamera) return;
    if (preset === 2) {
        camera = planCamera;
    } else {
        camera = orbitCamera;
        const angles = {1: Math.PI / 2, 3: Math.PI / 2, 4: Math.PI,
            5: -Math.PI / 2, 6: 0};
        cameraAngle.x = angles[preset];
        cameraAngle.y = preset === 1 ? 0 :
            THREE.MathUtils.degToRad(85) - new THREE.Spherical().setFromVector3(cameraOffset).phi;
    }
    updateMainCameraPose();
};

// Render loop
const animate = () => {
    requestAnimationFrame(animate);
    if (drone && drone.mesh) {
        enforceTerrainCollision();
        updateMainCameraPose();

        updateDroneCameraPose();
        updateDroneGuides();

        // Keep the directional light and shadow camera centered on the drone.
        if (directionalLight) {
            directionalLight.position.set(drone.mesh.position.x, drone.mesh.position.y + 100, drone.mesh.position.z);
            directionalLight.target.position.copy(drone.mesh.position);
            directionalLight.target.updateMatrixWorld();
        }

        if (drone.smoke && drone.flying) {
            addSmokePoint(drone.mesh.position);
        } else {
            // Do not fill the gap when smoke is turned back on.
            lastSmokeSample = null;
        }
    }
    const viewportWidth = renderer.domElement.clientWidth;
    const viewportHeight = renderer.domElement.clientHeight;
    const showDroneCameraPreview = droneCameraPanel.style.display !== 'none';
    const shouldRenderDroneCamera = showDroneCameraPreview || !!droneVideoRecording;

    // Render the on-board view offscreen first. The texture is composited after
    // the main scene, avoiding a second WebGL context and keeping layout clean.
    if (shouldRenderDroneCamera) {
        renderDroneCameraToTarget();
        copyDroneCameraFrameToVideo();
    }

    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, viewportWidth, viewportHeight);
    const mainViewFog = scene.fog;
    // A map view must remain readable regardless of its virtual camera height.
    if (camera === planCamera) scene.fog = null;
    try {
        renderer.render(scene, camera);
    } finally {
        scene.fog = mainViewFog;
    }
    measurementRuler.render();

    if (showDroneCameraPreview) {
        const previewWidth = droneCameraPanel.clientWidth;
        const previewHeight = droneCameraPanel.clientHeight;
        const previewInset = 8;
        renderer.setViewport(
            previewInset,
            viewportHeight - previewHeight - previewInset,
            previewWidth,
            previewHeight
        );
        renderer.setScissor(
            previewInset,
            viewportHeight - previewHeight - previewInset,
            previewWidth,
            previewHeight
        );
        renderer.setScissorTest(true);
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(droneCameraPreviewScene, droneCameraPreviewCamera);
        renderer.autoClear = autoClear;
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportWidth, viewportHeight);
    }
};

// Scene and camera reset
const resetCameraView = () => {
    cameraAngle.x = Math.PI / 2;
    cameraAngle.y = 0;
    cameraOffset.copy(defaultCameraOffset);
    camera.position.set(4, 0, 4);
};

const resetScene = () => {
    if (collisionEmergencyActive) {
        animationGeneration++;
        collisionEmergencyActive = false;
    }
    const startAltitude = getSafeAltitudeAt(0, 0);
    drone.mesh.position.set(0, startAltitude, 0);
    drone.mesh.rotation.set(0, 0, 0);
    drone.altitude = startAltitude;
    drone.direction = 0;
    drone.smoke = 0;
    if (camera !== planCamera) resetCameraView();
    clearInterval(drone.propellerInterval);
    drone.propellerInterval = null;
    drone.flying = false;
    rememberSafeDronePosition();
    updateStatus();

    clearSmokeTrail();
    updateDroneGuides();
};
