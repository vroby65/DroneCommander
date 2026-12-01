// Synthetic camera frames are a fixed, small readback of the Three.js world.
// The worker receives only these pixels, with no camera or browser privileges.
const SimulatedCamera = (() => {
    const width = 160;
    const height = 120;
    let camera;
    let renderTarget;
    let course;

    function topDownFrame(bottomUp, frameWidth, frameHeight) {
        const pixels = new Uint8Array(bottomUp.length);
        const stride = frameWidth * 4;
        for (let row = 0; row < frameHeight; row++) {
            const start = (frameHeight - 1 - row) * stride;
            pixels.set(bottomUp.subarray(start, start + stride), row * stride);
        }
        return { width: frameWidth, height: frameHeight, pixels };
    }

    function aim(lens) {
        if (lens === 'forward') {
            updateDroneCameraPose();
            camera.position.copy(droneCamera.position);
            camera.quaternion.copy(droneCamera.quaternion);
            camera.fov = droneCamera.fov;
        } else {
            camera.position.copy(drone.mesh.position);
            camera.position.y -= 0.8;
            camera.up.copy(resolveRelativeOffset(0, 0, 1, drone.direction));
            camera.lookAt(camera.position.x, camera.position.y - 1, camera.position.z);
            camera.fov = 85;
        }
        camera.updateProjectionMatrix();
    }

    function capture(lens) {
        if (lens !== 'down' && lens !== 'forward') throw new Error('Choose the down or forward camera');
        if (!renderer || !scene || !drone?.mesh) throw new Error('The simulated camera is loading');
        camera ??= new THREE.PerspectiveCamera(75, width / height, 0.1, 3000);
        renderTarget ??= new THREE.WebGLRenderTarget(width, height, { depthBuffer: true });
        aim(lens);

        const priorTarget = renderer.getRenderTarget();
        const shadowUpdates = renderer.shadowMap.autoUpdate;
        const aircraftVisible = drone.mesh.visible;
        const bottomUp = new Uint8Array(width * height * 4);
        try {
            renderer.shadowMap.autoUpdate = false;
            drone.mesh.visible = false;
            renderer.setRenderTarget(renderTarget);
            renderer.render(scene, camera);
            renderer.readRenderTargetPixels(renderTarget, 0, 0, width, height, bottomUp);
        } finally {
            renderer.setRenderTarget(priorTarget);
            renderer.shadowMap.autoUpdate = shadowUpdates;
            drone.mesh.visible = aircraftVisible;
        }
        return topDownFrame(bottomUp, width, height);
    }

    function showCourse(visible) {
        if (visible && !course) {
            course = new THREE.Group();
            course.userData = { type: 'keep', noCollision: true, noShadow: true };
            function paint(x, y, z, length, span, color) {
                const shape = new THREE.Mesh(
                    new THREE.PlaneGeometry(length, span),
                    new THREE.MeshBasicMaterial({ color, fog: false })
                );
                shape.rotation.x = -Math.PI / 2;
                shape.position.set(x, y, z);
                shape.userData = { noCollision: true, noShadow: true };
                course.add(shape);
            }
            paint(-26.5, 0.16, 4, 36, 1.5, 0xffda25);
            paint(-48, 0.17, 4, 11, 11, 0x26313b);
            paint(-48, 0.18, 4, 9, 9, 0xff299d);
            scene.add(course);
        }
        if (course) course.visible = visible;
    }

    if (typeof window === 'object') {
        const updateCourse = ({ detail }) => showCourse(
            detail.mode === 'python' && detail.scenario === 'campo.json' && detail.ready
        );
        window.addEventListener('dronecommander:modechange', updateCourse);
        window.addEventListener('dronecommander:flightframe', updateCourse);
        window.addEventListener('dronecommander:flightreset', updateCourse);
    }
    return { topDownFrame, capture };
})();

if (typeof module === 'object' && module.exports) module.exports = SimulatedCamera;
