(function () {
    'use strict';

    const isNode = typeof module === 'object' && module.exports;
    const ghost = isNode ? require('./academy-ghost.js') : window.AcademyGhost;
    const { t, number } = isNode ? require('./localization.js').createLocale('en') : DroneLocale;
    const STORAGE_KEY = 'droneCommanderAcademyBests';
    const FIELD = 'campo.json';
    const HOVER_HEIGHT = 0.32;
    const HOVER_RADIUS = 0.15;
    const HOVER_HEIGHT_TOLERANCE = 0.08;
    const HOVER_SPEED = 0.12;
    const HOVER_SECONDS = 3;
    const LAUNCH = { x: 0, y: HOVER_HEIGHT, z: 0 };
    const PAD = { x: -3.875, y: 0.078, z: -1.175 };
    const HEADINGS = [90, 180];
    const CORNERS = [
        { x: -0.75, y: HOVER_HEIGHT, z: 0 },
        { x: -0.75, y: HOVER_HEIGHT, z: -0.75 },
        { x: 0, y: HOVER_HEIGHT, z: -0.75 },
        LAUNCH
    ];
    // The five archways in details-campo.obj face toward decreasing world Z.
    // The scoring aperture leaves a small margin around the drone's center.
    const GATES = [
        { x: -1.625, z: -0.875, ceiling: 0.675 },
        { x: -1.625, z: -2.125, ceiling: 0.525 },
        { x: -1.625, z: -3.375, ceiling: 0.375 },
        { x: -1.625, z: -5.125, ceiling: 0.575 },
        { x: -1.625, z: -6.875, ceiling: 0.675 }
    ];
    const GATE_HALF_WIDTH = 0.31;
    const GATE_FLOOR = 0.075;
    const GATE_STAGING_DISTANCE = 0.25;

    const lessons = {
        takeoff: {
            title: 'Takeoff & landing',
            description: 'Take off and land within 25 cm of where you started.',
            landing: LAUNCH, tolerance: 0.25, steps: 0,
            example: 'examples/academy-takeoff.xml'
        },
        hover: {
            title: 'Steady hover',
            description: 'Hold a steady hover over the launch point for 3 seconds, then land nearby.',
            landing: LAUNCH, tolerance: 0.25, steps: 1,
            example: 'examples/academy-takeoff.xml'
        },
        orientation: {
            title: 'Orientation',
            description: 'Stay near the launch point as you turn to 90° and 180°. Use the Observer camera to watch the nose.',
            landing: LAUNCH, tolerance: 0.25, steps: HEADINGS.length
        },
        square: {
            title: 'Square flight',
            description: 'Visit four corners of a 75 cm square at takeoff height, then land at the launch point.',
            landing: LAUNCH, tolerance: 0.25, steps: CORNERS.length,
            example: 'examples/academy-square.xml'
        },
        gates: {
            title: 'Gate course',
            description: 'Approach the first orange-and-white gate from the launch side. Fly under each bar in order, then land in a clear area.',
            landing: null, steps: GATES.length,
            example: 'examples/campo-di-volo.xml'
        },
        precision: {
            title: 'Precision landing',
            description: 'Find the blue landing pad with the white H and touch down within 20 cm of its center.',
            landing: PAD, tolerance: 0.20, steps: 0
        }
    };

    function horizontalDistance(a, b) {
        return Math.hypot(a.x - b.x, a.z - b.z);
    }

    function headingError(actual, target) {
        return Math.abs((((actual - target + 180) % 360) + 360) % 360 - 180);
    }

    function crossedGate(a, b, gate) {
        if (!a || a.z <= gate.z || b.z > gate.z) return null;
        const fraction = (gate.z - a.z) / (b.z - a.z);
        const xError = Math.abs(a.x + (b.x - a.x) * fraction - gate.x);
        const height = a.y + (b.y - a.y) * fraction;
        if (xError > GATE_HALF_WIDTH || height < GATE_FLOOR || height > gate.ceiling) return null;
        return xError;
    }

    function createAttempt(id) {
        const lesson = lessons[id];
        const recording = ghost?.createReplayTrack();
        let elapsed = 0;
        let progress = 0;
        let hoverSeconds = 0;
        let longestHover = 0;
        let headingSeconds = 0;
        let gateError = 0;
        let previous = null;
        let departed = false;
        let airborne = false;
        let result = null;

        function getState() {
            return { elapsed, progress, hoverSeconds: longestHover, departed, airborne, result };
        }

        function finish(sample, collisions) {
            const landingError = collisions || !lesson.landing ? null : horizontalDistance(sample, lesson.landing);
            const accuracyError = id === 'gates' ? gateError / GATES.length : landingError;
            const passed = collisions === 0 && airborne && progress === lesson.steps &&
                (landingError === null || landingError <= lesson.tolerance + 1e-9);
            let score = 0;
            if (passed) {
                const errorFraction = accuracyError / (lesson.tolerance ?? GATE_HALF_WIDTH);
                score = Math.round(100 * Math.max(0, 1 - errorFraction));
            }
            result = { passed, score, elapsed, landingError, accuracyError, collisions, progress };
            const track = passed ? recording?.finish(elapsed, sample) : null;
            if (track) result.track = track;
        }

        function fly(sample, dt) {
            const nearLaunch = horizontalDistance(sample, LAUNCH);
            const level = Math.abs(sample.altitude - HOVER_HEIGHT);

            if (id === 'hover') {
                const steady = nearLaunch <= HOVER_RADIUS && level <= HOVER_HEIGHT_TOLERANCE &&
                    sample.speed <= HOVER_SPEED;
                hoverSeconds = steady ? hoverSeconds + dt : 0;
                longestHover = Math.max(longestHover, hoverSeconds);
                if (hoverSeconds + 1e-9 >= HOVER_SECONDS) progress = 1;
            } else if (id === 'orientation') {
                const steady = nearLaunch <= 0.35 && level <= 0.15 &&
                    headingError(sample.heading, HEADINGS[progress]) <= 12;
                headingSeconds = steady ? headingSeconds + dt : 0;
                if (headingSeconds >= 0.5) {
                    progress++;
                    headingSeconds = 0;
                }
            } else if (id === 'square') {
                if (horizontalDistance(sample, CORNERS[progress]) <= 0.14 && level <= 0.12) progress++;
            } else if (id === 'gates') {
                while (progress < GATES.length) {
                    const error = crossedGate(previous, sample, GATES[progress]);
                    if (error === null) break;
                    gateError += error;
                    progress++;
                }
            }
        }

        function update(sample) {
            if (result) return getState();
            if (sample.collided || sample.phase === 'collision') {
                finish(sample, 1);
                return getState();
            }
            if (sample.phase === 'grounded') {
                if (departed) finish(sample, 0);
                else recording?.record(0, sample);
                return getState();
            }
            if (!departed) recording?.record(0, sample);
            const dt = Number.isFinite(sample.elapsed) ? Math.max(0, sample.elapsed) : 0;
            departed = true;
            elapsed += dt;
            recording?.record(elapsed, sample);
            if (sample.phase === 'flying') {
                airborne = true;
                if (progress < lesson.steps) fly(sample, dt);
                previous = sample;
            } else {
                previous = null;
            }
            return getState();
        }

        function getTarget() {
            if (result) return null;
            if (id === 'square' && progress < lesson.steps) return CORNERS[progress];
            if (id === 'gates' && progress < lesson.steps) {
                const gate = GATES[progress];
                const approach = previous && previous.z <= gate.z;
                return {
                    x: gate.x,
                    y: Math.min(HOVER_HEIGHT, gate.ceiling - 0.08),
                    z: gate.z + (approach ? GATE_STAGING_DISTANCE : 0)
                };
            }
            return lesson.landing;
        }

        return { update, getState, getTarget };
    }

    function recordPersonalBest(bests, id, result) {
        if (!result.passed) return bests;
        const best = bests[id];
        if (best) {
            if (best.score > result.score) return bests;
            if (best.score === result.score) {
                const bestError = best.accuracyError ?? best.landingError ?? 0;
                const currentError = result.accuracyError ?? result.landingError ?? 0;
                if (bestError < currentError || (bestError === currentError && best.elapsed <= result.elapsed)) {
                    return bests;
                }
            }
        }
        return { ...bests, [id]: result };
    }

    function readBests(storage) {
        try {
            const data = JSON.parse((storage ?? window.localStorage).getItem(STORAGE_KEY));
            return Object.fromEntries(Object.keys(lessons).filter(id =>
                data?.[id]?.passed === true && Number.isFinite(data[id].score) &&
                Number.isFinite(data[id].elapsed)
            ).map(id => {
                const { track, ...record } = data[id];
                if (ghost?.isReplayTrack(track)) record.track = track;
                return [id, record];
            }));
        } catch {
            return {};
        }
    }

    function meters(value) {
        return `${Math.round(value * 100)} cm`;
    }

    function directions(from, target) {
        const dx = target.x - from.x;
        const dz = target.z - from.z;
        const heading = (from.heading || 0) * Math.PI / 180;
        const forward = -dx * Math.cos(heading) - dz * Math.sin(heading);
        const right = dx * Math.sin(heading) - dz * Math.cos(heading);
        const vertical = target.y - from.y;
        const parts = [];
        if (Math.abs(forward) > 0.05) parts.push(t(forward > 0 ? '{distance} ahead' : '{distance} back', { distance: meters(Math.abs(forward)) }));
        if (Math.abs(right) > 0.05) parts.push(t(right > 0 ? '{distance} right' : '{distance} left', { distance: meters(Math.abs(right)) }));
        if (Math.abs(vertical) > 0.06) parts.push(t(vertical > 0 ? '{distance} above' : '{distance} below', { distance: meters(Math.abs(vertical)) }));
        return parts.join(' · ') || t('Over target');
    }

    function feedback(id, state) {
        const lesson = lessons[id];
        const { result, airborne, departed, progress } = state;
        if (result?.collisions) return t('Collision. Retry and leave more space around the obstacle.');
        if (result?.passed) return t('Lesson complete. Try again to improve your accuracy.');
        if (result && !airborne) return t('Let takeoff complete before landing.');
        if (result && progress < lesson.steps) return t('Complete every step before landing and try again.');
        if (result) return t('Touch down within {distance} of the target on your next attempt.', { distance: meters(lesson.tolerance) });
        if (!airborne) return t(departed ? 'Climbing to hover height.' : 'Use Take off to begin, then fly the lesson.');
        if (id === 'hover' && !progress) return t('Release the controls near the launch point and let the drone settle.');
        if (id === 'orientation' && progress < lesson.steps) return t('Turn to {heading}° and hold for half a second.', { heading: HEADINGS[progress] });
        if (id === 'square' && progress < lesson.steps) return t('Fly to corner {current} of {total} at takeoff height.', { current: progress + 1, total: lesson.steps });
        if (id === 'gates' && progress < lesson.steps) {
            return t('Pass under gate {current} of {total} from the launch side.', { current: progress + 1, total: lesson.steps });
        }
        if (id === 'precision') return t('Center over the H, let horizontal motion settle, then land.');
        if (id === 'gates') return t('All gates cleared. Find an open patch and land.');
        return t('Return to the launch point, settle into a hover and land.');
    }

    function mount(root, { onStart, onBlockly } = {}) {
        let selected = 'takeoff';
        let attempt = null;
        let latest = null;
        let starting = false;
        let startError = '';
        let revision = 0;
        let lastPaint = 0;
        let bests = readBests();
        let comparisonTrack = null;
        let ghostPose = null;
        const doc = root.ownerDocument;

        function element(parent, tag, className, copy) {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (copy) node.textContent = t(copy);
            parent.append(node);
            return node;
        }

        element(root, 'h2', 'academy-heading', 'Flight Academy');
        const select = element(root, 'select', 'academy-lessons');
        select.setAttribute('aria-label', t('Flight lesson'));
        for (const [id, lesson] of Object.entries(lessons)) {
            element(select, 'option', '', lesson.title).value = id;
        }
        const description = element(root, 'p', 'academy-description');
        const actions = element(root, 'div', 'academy-actions');
        const startButton = element(actions, 'button', '', 'Start lesson');
        const blocklyButton = element(actions, 'button', '', 'Open Blockly example');
        startButton.type = blocklyButton.type = 'button';
        const target = element(root, 'p', 'academy-target');
        const stats = element(root, 'p', 'academy-stats');
        const status = element(root, 'p', 'academy-feedback');
        status.setAttribute('role', 'status');
        const best = element(root, 'p', 'academy-best');
        const ghostControl = element(root, 'div', 'academy-ghost-toggle');
        const ghostLabel = element(ghostControl, 'label', '');
        const ghostToggle = element(ghostLabel, 'input', '');
        ghostToggle.type = 'checkbox';
        element(ghostLabel, 'span', '', 'Show best-run ghost');
        const ghostStatus = element(root, 'p', 'academy-ghost-status',
            'The purple aircraft shows your best run during a retry.');
        const rules = element(root, 'details', 'academy-rules');
        element(rules, 'summary', '', 'How scoring works');
        const scoring = element(rules, 'p', '');

        function render() {
            const lesson = lessons[selected];
            const state = attempt?.getState();
            const waypoint = attempt?.getTarget();
            const result = state?.result;
            const record = bests[selected];
            description.textContent = t(lesson.description);
            select.disabled = startButton.disabled = starting;
            startButton.textContent = t(starting ? 'Loading Flight Field…' : state ? 'Retry lesson' : 'Start lesson');
            blocklyButton.hidden = !lesson.example || !onBlockly;
            blocklyButton.disabled = starting;
            const guide = waypoint && latest && (state.airborne || selected === 'precision')
                ? directions(latest, waypoint)
                : '';
            target.textContent = guide;
            target.hidden = !guide;

            const metrics = [];
            if (state?.departed || result) metrics.push(t('{time} s elapsed', { time: number(state.elapsed, 1) }));
            if (state && selected === 'hover') {
                const seconds = state.progress ? HOVER_SECONDS : Math.floor(state.hoverSeconds * 10) / 10;
                metrics.push(t('{time}/3 s steady', { time: number(seconds, 1) }));
            }
            if (state && selected === 'gates') metrics.push(t('{current}/{total} gates', { current: state.progress, total: lesson.steps }));
            if (state && ['orientation', 'square'].includes(selected)) metrics.push(t('{current}/{total} steps', { current: state.progress, total: lesson.steps }));
            if (result?.landingError != null) metrics.push(t('{distance} landing error', { distance: meters(result.landingError) }));
            if (result) metrics.push(
                t(result.collisions === 1 ? '{count} collision' : '{count} collisions', { count: result.collisions }),
                t('Score {score}/100', { score: result.score })
            );
            stats.textContent = metrics.join(' · ');
            stats.hidden = metrics.length === 0;
            const message = startError || (starting ? t('Preparing the flight field.') : state ? feedback(selected, state) :
                t('Start the lesson to track your flight and earn a score.'));
            if (status.textContent !== message) status.textContent = message;
            best.textContent = record
                ? t('Personal best {score}/100 · {time} s', { score: record.score, time: number(record.elapsed, 1) })
                : '';
            best.hidden = !record;
            ghostControl.hidden = !record?.track;
            ghostToggle.disabled = starting;
            ghostStatus.hidden = ghostControl.hidden || !ghostToggle.checked;
            scoring.textContent = selected === 'gates'
                ? t('Fly through all five gates in order and land. Passing through their centers earns 100. The score drops with average sideways error.')
                : t('Finish every step and land within {distance} of the target. Centered landings earn 100. The score drops as the landing error grows.', {
                    distance: meters(lesson.tolerance)
                });
            scoring.textContent += ' ' + t('Collisions end the attempt. Time breaks ties between equally accurate flights.');
        }

        function updateGhost() {
            const state = attempt?.getState();
            ghostPose = ghostToggle.checked && latest?.ready && state?.departed && !state.result
                ? ghost?.replayPoseAt(comparisonTrack, state.elapsed) ?? null
                : null;
            ghost?.showPose?.(ghostPose);
        }

        function reset() {
            revision++;
            attempt = null;
            latest = null;
            starting = false;
            startError = '';
            comparisonTrack = null;
            updateGhost();
            render();
        }

        function update(sample) {
            if (sample.mode !== 'academy' || sample.scenario !== FIELD) {
                if (attempt) reset();
                return;
            }
            latest = sample;
            if (!sample.ready && !sample.collided) {
                updateGhost();
                return;
            }
            if (!attempt || attempt.getState().result) return;
            const state = attempt.update(sample);
            updateGhost();
            if (state.result) {
                const updated = recordPersonalBest(bests, selected, state.result);
                if (updated !== bests) {
                    bests = updated;
                    try {
                        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bests));
                    } catch {
                        // Storage may be unavailable in private or embedded contexts.
                    }
                }
            }
            const now = performance.now();
            if (state.result || now - lastPaint >= 100) {
                lastPaint = now;
                render();
            }
        }

        async function start() {
            reset();
            const preparing = revision;
            const id = selected;
            starting = true;
            render();
            try {
                const ready = await onStart?.(id);
                if (preparing !== revision) return;
                if (ready === false) throw new Error('Flight Field is unavailable');
                comparisonTrack = bests[id]?.track ?? null;
                attempt = createAttempt(id);
            } catch {
                if (preparing !== revision) return;
                startError = t('The Flight Field could not be prepared. Try starting the lesson again.');
            } finally {
                if (preparing === revision) {
                    starting = false;
                    render();
                }
            }
        }

        select.addEventListener('change', () => {
            selected = select.value;
            reset();
        });
        startButton.addEventListener('click', start);
        ghostToggle.addEventListener('change', () => {
            updateGhost();
            render();
        });
        blocklyButton.addEventListener('click', () => onBlockly?.(lessons[selected].example));
        window.addEventListener('dronecommander:flightframe', event => update(event.detail));
        window.addEventListener('dronecommander:collision', event => update(event.detail));
        window.addEventListener('dronecommander:flightreset', () => {
            if (!starting && attempt) reset();
        });
        render();
        return {
            update, reset, render,
            getTarget: () => attempt?.getTarget() ?? null,
            getGhostPose: () => ghostPose
        };
    }

    function passedAnyGate(previous, current) {
        if (!previous || !current) return false;
        return GATES.some(gate => crossedGate(previous, current, gate) !== null ||
            crossedGate(current, previous, gate) !== null);
    }
    const api = { createAttempt, recordPersonalBest, readBests, mount, passedAnyGate };
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window === 'object') window.FlightAcademy = api;
}());
