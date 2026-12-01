// Convert sampled Free Flight poses (metres, clockwise heading) to normal lab programs.
const FlightRecording = (() => {
    const turnDelta = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
    const rounded = n => Math.round(n * 100) / 100;

    function waypoints(track) {
        let heading = 0;
        const points = track.map(([, x, y, z, angle]) => {
            heading += turnDelta(heading, angle);
            // One degree has the same weight as one centimetre in the simplifier.
            return [x, y, z, heading / 100];
        });
        const result = [points[0]];
        function simplify(first, last) {
            const start = points[first];
            const segment = points[last].map((v, i) => v - start[i]);
            const lengthSquared = segment.reduce((sum, v) => sum + v * v, 0);
            let maxError = .025 ** 2;
            let corner = -1;
            for (let j = first + 1; j < last; j++) {
                const offset = points[j].map((v, i) => v - start[i]);
                const dot = offset.reduce((sum, v, i) => sum + v * segment[i], 0);
                const t = lengthSquared ? Math.max(0, Math.min(1, dot / lengthSquared)) : 0;
                const error = offset.reduce((sum, v, i) => sum + (v - t * segment[i]) ** 2, 0);
                if (error > maxError) {
                    maxError = error;
                    corner = j;
                }
            }
            if (corner < 0) result.push(points[last]);
            else {
                simplify(first, corner);
                simplify(corner, last);
            }
        }
        simplify(0, points.length - 1);
        return result;
    }

    function block(type, fields = {}) {
        const values = Object.entries(fields).map(([name, n]) =>
            '<value name="' + name + '"><shadow type="math_number"><field name="NUM">' +
            n + '</field></shadow></value>').join('');
        return '<block type="' + type + '">' + values;
    }

    function compile(track, scale) {
        const points = waypoints(track);
        const blocks = [block('take_off'), block('set_altitude', { ALTITUDE: rounded(points[0][1] * scale) })];
        const lines = ['from djitellopy import Tello', '', 'drone = Tello()', 'drone.connect()', 'drone.takeoff()'];
        let shortMoves = false;
        // Track the position Python can actually reach so rounding and tiny skipped
        // components are compensated at the next waypoint.
        let [px, py, pz] = points[0];
        let pythonHeading = 0;
        function pythonMove(positive, negative, distance) {
            const cm = Math.round(Math.abs(distance) * 100);
            if (cm < 20) {
                if (cm > 0) shortMoves = true;
                return 0;
            }
            const parts = Math.ceil(cm / 500);
            if (parts + lines.length > 240) throw new Error('Route too complex');
            for (let i = 0; i < parts; i++) {
                const amount = Math.floor(cm / parts) + Number(i < cm % parts);
                lines.push('drone.' + (distance > 0 ? positive : negative) + '(' + amount + ')');
            }
            return Math.sign(distance) * cm / 100;
        }
        for (let i = 1; i < points.length; i++) {
            const [x, y, z, h] = points[i];
            const [ax, ay, az, ah] = points[i - 1];
            const rad = ah * 100 * Math.PI / 180;
            const right = rounded(((x - ax) * Math.sin(rad) - (z - az) * Math.cos(rad)) * scale);
            const forward = rounded((-(x - ax) * Math.cos(rad) - (z - az) * Math.sin(rad)) * scale);
            const up = rounded((y - ay) * scale);
            const turn = rounded((h - ah) * 100);
            if ([right, forward, up].filter(Boolean).length > 1) {
                blocks.push(block('move_by', { X: right, Y: up, Z: forward }));
            } else if (right) blocks.push(block('slide', { SLIDE: right }));
            else if (forward) blocks.push(block('walk', { DIST: forward }));
            else if (up) blocks.push(block('change_altitude', { ALTITUDE: up }));
            if (turn) blocks.push(block('change_angle', { ANGLE: turn }));

            const angle = pythonHeading * Math.PI / 180;
            const dx = x - px, dz = z - pz;
            const climb = y - py;
            if (climb > 0) py += pythonMove('move_up', 'move_down', climb);
            const f = pythonMove('move_forward', 'move_back', -dx * Math.cos(angle) - dz * Math.sin(angle));
            const r = pythonMove('move_right', 'move_left', dx * Math.sin(angle) - dz * Math.cos(angle));
            px += r * Math.sin(angle) - f * Math.cos(angle);
            pz -= r * Math.cos(angle) + f * Math.sin(angle);
            if (climb < 0) py += pythonMove('move_up', 'move_down', climb);
            const degrees = Math.round(h * 100) - pythonHeading;
            for (let left = Math.abs(degrees); left > 0; left -= 360) {
                lines.push('drone.rotate_' + (degrees > 0 ? 'clockwise' : 'counter_clockwise') +
                    '(' + Math.min(360, left) + ')');
            }
            pythonHeading += degrees;
            if (lines.length > 240 || blocks.length > 200) throw new Error('Route too complex');
        }
        blocks.push(block('land'));
        lines.push('drone.land()', 'drone.end()');
        const chain = blocks.reduceRight((next, opening) =>
            opening + (next ? '<next>' + next + '</next>' : '') + '</block>', '');
        const xml = '<xml xmlns="https://developers.google.com/blockly/xml"><block type="start_block" x="20" y="20"><next>' +
            chain + '</next></block></xml>';
        return { xml, python: lines.join('\n'), shortMoves };
    }
    return { compile };
})();
if (typeof module === 'object' && module.exports) module.exports = FlightRecording;
