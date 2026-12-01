// Training-mode visuals attach to the legacy aircraft transform and never
// participate in collision checks.
(() => {
    let aircraft;
    let artwork;
    let rotors;
    let marker;

    function buildAircraft(root) {
        artwork = new THREE.Group();
        artwork.userData.noCollision = true;
        root.add(artwork);
        const finish = color => new THREE.MeshPhongMaterial({ color, shininess: 25 });
        const pearl = finish(0xf2eee1);
        const graphite = finish(0x202d35);
        const rotorMaterial = finish(0x273b40);
        const lens = finish(0x172337);
        const front = new THREE.MeshBasicMaterial({ color: 0x38dfc4 });
        const rear = new THREE.MeshBasicMaterial({ color: 0xe59838 });
        const sweptDisc = new THREE.MeshBasicMaterial({
            color: 0x2c4a50, transparent: true, opacity: 0.19, depthWrite: false
        });

        function mesh(parent, geometry, material, x, y, z) {
            const piece = new THREE.Mesh(geometry, material);
            piece.position.set(x, y, z);
            piece.userData.noCollision = true;
            piece.castShadow = true;
            parent.add(piece);
            return piece;
        }

        const box = (parent, w, h, d, material, x, y, z) =>
            mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
        const cylinder = (parent, radius, height, material, x, y, z) =>
            mesh(parent, new THREE.CylinderGeometry(radius, radius, height, 16), material, x, y, z);

        const contour = new THREE.Shape();
        contour.moveTo(-444, -179);
        contour.quadraticCurveTo(-444, -270, -274, -270);
        contour.lineTo(250, -220);
        contour.quadraticCurveTo(380, -203, 380, -128);
        contour.lineTo(380, 128);
        contour.quadraticCurveTo(380, 203, 250, 220);
        contour.lineTo(-274, 270);
        contour.quadraticCurveTo(-444, 270, -444, 179);
        contour.closePath();
        const housingGeometry = new THREE.ExtrudeGeometry(contour, {
            depth: 108, bevelEnabled: true, bevelThickness: 20, bevelSize: 24,
            bevelSegments: 2, curveSegments: 5
        });
        const body = mesh(artwork, housingGeometry, graphite, 0, -80, 0);
        body.rotation.x = -Math.PI / 2;
        const shell = mesh(artwork, housingGeometry, pearl, 0, 28, 0);
        shell.rotation.x = -Math.PI / 2;
        const cameraLens = cylinder(artwork, 62, 42, lens, -437, -6, 0);
        cameraLens.rotation.z = Math.PI / 2;
        box(artwork, 25, 38, 225, front, -442, 73, 0);

        rotors = [];
        for (const x of [-555, 555]) {
            for (const z of [-560, 560]) {
                const arm = box(artwork, Math.hypot(x, z), 72, 110, graphite, x / 2, 5, z / 2);
                arm.rotation.y = -Math.atan2(z, x);
                cylinder(artwork, 114, 170, graphite, x, 38, z);
                cylinder(artwork, 65, 115, graphite, x, -82, z);
                cylinder(artwork, 116, 24, x < 0 ? front : rear, x, 124, z);
                const blade = box(artwork, 494, 18, 53, rotorMaterial, x, 151, z);
                blade.rotation.y = x * z > 0 ? 0.6 : -0.6;
                const disc = mesh(artwork, new THREE.CircleGeometry(249, 20), sweptDisc, x, 152, z);
                disc.rotation.x = -Math.PI / 2;
                disc.castShadow = false;
                rotors.push({ blade, disc });
            }
        }
    }

    function showAircraft(training, flying = false) {
        if (!drone?.mesh) return;
        if (training && aircraft !== drone.mesh) {
            aircraft = drone.mesh;
            buildAircraft(aircraft);
        }
        if (!artwork) return;
        artwork.visible = training;
        aircraft.material.visible = !training;
        for (const propeller of drone.propellers) propeller.visible = !training;
        for (const rotor of rotors) {
            rotor.blade.visible = !flying;
            rotor.disc.visible = flying;
        }
    }

    function showTarget(target) {
        if (target && !marker) {
            marker = new THREE.Mesh(
                new THREE.RingGeometry(3.4, 4.1, 32),
                new THREE.MeshBasicMaterial({
                    color: 0x7af5cc, side: THREE.DoubleSide, transparent: true,
                    opacity: 0.82, depthWrite: false
                })
            );
            marker.rotation.x = -Math.PI / 2;
            marker.userData = { type: 'keep', noCollision: true, noShadow: true };
            scene.add(marker);
        }
        if (!marker) return;
        marker.visible = Boolean(target);
        const scale = manualFlight.sceneUnitsPerMetre;
        if (target) marker.position.set(target.x * scale, target.y * scale + 0.3, target.z * scale);
    }

    window.addEventListener('dronecommander:flightframe', ({ detail }) => {
        showAircraft(true, detail.flying);
        showTarget(detail.mode === 'academy' ? window.droneCommanderAcademy?.getTarget() : null);
    });
    window.addEventListener('dronecommander:modechange', ({ detail }) => {
        showAircraft(detail.mode !== 'blockly');
        showTarget(null);
    });
})();
