(function () {
    'use strict';

    const MAX_SAMPLES = 900;
    const normalizeHeading = degrees => ((degrees % 360) + 360) % 360;

    function createReplayTrack() {
        let samples = [];
        let interval = 0.1;
        const quantize = value => Math.round(value * 1000) / 1000;

        function record(elapsed, { x, y, z, heading }, final = false) {
            if (![elapsed, x, y, z, heading].every(Number.isFinite) || elapsed < 0) return;
            const last = samples.at(-1);
            if ((!last && elapsed !== 0) || (last && elapsed < last[0])) return;
            if (last && !final && elapsed - last[0] < interval) return;
            const point = [elapsed, quantize(x), quantize(y), quantize(z), normalizeHeading(quantize(heading))];
            if (last?.[0] === elapsed) {
                samples[samples.length - 1] = point;
                return;
            }
            if (samples.length === MAX_SAMPLES) {
                // Reduce earlier sampling density so long flights retain both endpoints.
                samples = samples.filter((_, index) => index % 2 === 0);
                interval *= 2;
            }
            samples.push(point);
        }

        function finish(elapsed, pose) {
            record(elapsed, pose, true);
            return samples.length > 1 ? samples.slice() : null;
        }

        return { record, finish };
    }

    function isReplayTrack(track) {
        if (!Array.isArray(track) || track.length < 2 || track.length > MAX_SAMPLES || track[0]?.[0] !== 0) return false;
        let previous = -Infinity;
        for (const point of track) {
            if (!Array.isArray(point) || point.length !== 5) return false;
            const [elapsed, x, y, z, heading] = point;
            if (![elapsed, x, y, z, heading].every(Number.isFinite) ||
                elapsed <= previous || heading < 0 || heading >= 360) return false;
            previous = elapsed;
        }
        return true;
    }

    function replayPoseAt(track, elapsed) {
        if (!track?.length || !Number.isFinite(elapsed) || elapsed < 0 || elapsed > track.at(-1)[0]) return null;

        let before = 0;
        let after = track.length - 1;
        while (after - before > 1) {
            const mid = Math.floor((before + after) / 2);
            if (track[mid][0] <= elapsed) before = mid;
            else after = mid;
        }
        const [start, x, y, z, heading] = track[before];
        const [end, nextX, nextY, nextZ, nextHeading] = track[after];
        const fraction = (elapsed - start) / (end - start);
        const turn = normalizeHeading(nextHeading - heading + 180) - 180;
        return {
            x: x + (nextX - x) * fraction,
            y: y + (nextY - y) * fraction,
            z: z + (nextZ - z) * fraction,
            heading: normalizeHeading(heading + turn * fraction)
        };
    }

    const api = { createReplayTrack, isReplayTrack, replayPoseAt };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'object') return;

    let ghost;

    function buildGhost() {
        const group = new THREE.Group();
        group.name = 'Flight Academy best-run ghost';
        group.userData.type = 'keep';

        const material = new THREE.MeshBasicMaterial({
            color: 0xc998ff, transparent: true, opacity: 0.72, depthWrite: false
        });
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(4.8, 1.0, 3.2),
            new THREE.MeshBasicMaterial({
                color: 0x8b43ea, transparent: true, opacity: 0.42, depthWrite: false
            })
        );
        group.add(body);

        const rotorRing = new THREE.RingGeometry(1.35, 1.75, 20);
        for (const x of [-2.8, 2.8]) {
            for (const z of [-2.8, 2.8]) {
                const rotor = new THREE.Mesh(rotorRing, material);
                rotor.position.set(x, 0.72, z);
                rotor.rotation.x = -Math.PI / 2;
                group.add(rotor);
            }
        }

        const nose = new THREE.Shape();
        nose.moveTo(-4.5, 0);
        nose.lineTo(-2.6, -1.15);
        nose.lineTo(-2.6, 1.15);
        nose.closePath();
        const arrow = new THREE.Mesh(new THREE.ShapeGeometry(nose), material);
        arrow.position.y = 0.72;
        arrow.rotation.x = -Math.PI / 2;
        group.add(arrow);

        group.traverse(piece => {
            piece.userData.noCollision = true;
            piece.userData.noShadow = true;
        });
        scene.add(group);
        return group;
    }

    function showPose(pose) {
        if (!pose) {
            if (ghost) ghost.visible = false;
            return;
        }
        ghost ??= buildGhost();
        const scale = manualFlight.sceneUnitsPerMetre;
        ghost.position.set(pose.x * scale, pose.y * scale, pose.z * scale);
        ghost.rotation.y = THREE.MathUtils.degToRad(-pose.heading);
        ghost.visible = true;
    }

    window.AcademyGhost = { ...api, showPose };
}());
