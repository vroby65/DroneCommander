// A voluntary, untimed island lesson. The simulator and editors own all flight actions.
function mountDockGuide(flight, loadStarter) {
    const { t, number } = DroneLocale;
    const el = id => document.getElementById(id);
    const panel = el('dockLesson'), reopen = el('showDockGuide'), action = el('dockAction');
    const starter = el('dockStarter'), hint = el('dockHint'), waypoint = el('dockWaypoint');
    const scenario = el('scenarioSelect');
    const island = 'isola.json';
    const activities = createScenarioActivities(flight);
    const thumbnail = panel.querySelector('.dock-preview');
    const previews = {
        'campo.json': 'screenshots/guide-gate.webp',
        'citta.json': 'screenshots/guide-kiosk.webp',
        'metropoli.json': 'screenshots/guide-plaza.webp',
        'isola.json': 'screenshots/island-dock.png'
    };
    const target = new THREE.Vector3(84, 11, 124);
    const projected = new THREE.Vector3();
    waypoint.querySelector('span').textContent = t('Dock');
    const storageKey = 'droneCommanderHideDockGuide';
    let dismissed = false;
    try { dismissed = localStorage.getItem(storageKey) === 'yes'; } catch { /* Session-only preference. */ }
    let active = false, result = '', loaded = false, screen = '', lastCue = '';

    const views = {
        invite: ['Land on the island dock', 'Fly to the white landing marks. Then teach the drone your route.', 'Start lesson'],
        loading: ['Preparing Tropical Island…', 'Your flight starts at the launch pad.'],
        unavailable: ['The island could not load', 'Try loading Tropical Island again.', 'Retry'],
        launch: ['Lift off from the launch pad', 'Take off, then turn to find the wooden pier.', 'Take off'],
        approach: ['Find the four white corners', 'Follow the dock to its wide end.'],
        align: ['Land inside the white corners', 'You are above the target. Bring the drone down.', 'Land'],
        missed: ['Try another approach', 'You landed outside the marks. Take off and line up again.', 'Take off'],
        landed: ['Dock landing complete', 'Can you repeat that flight with blocks?', 'Open Blockly Lab'],
        blockly: ['Build your dock route', 'Add movements between take off and land. Predict where the drone will stop.'],
        python: ['Write your dock route', 'Give one distance a name, then use it in a movement call.'],
        edited: ['Test your prediction', 'Add your movements, then run. Watch where the drone lands.', 'Run program'],
        revise: ['Adjust your route', 'Which distance or turn would bring you closer to the marks?', 'Run program'],
        coded: ['Your blocks reached the dock', 'Try expressing the same movements in Python.', 'Open Python Lab'],
        finished: ['Your Python route reached the dock', 'For a tighter landing, change one distance to reach the crate.', 'Finish lesson'],
    };
    const stages = { flight: '1 / 3 · Free Flight', blockly: '2 / 3 · Blockly Lab', python: '3 / 3 · Python Lab' };

    function aboveDock(state) {
        const scale = manualFlight.sceneUnitsPerMetre;
        return Math.abs(state.x * scale - target.x) <= 6.5 && Math.abs(state.z * scale - target.z) <= 6.25;
    }
    function remember(value) {
        dismissed = value;
        try { localStorage.setItem(storageKey, value ? 'yes' : 'no'); } catch { /* Session-only preference. */ }
    }
    function objective(state) {
        if (!active) return 'invite';
        if (!state.ready) return state.phase === 'unavailable' ? 'unavailable' : 'loading';
        if (state.mode === 'flight') {
            if (state.flying) return aboveDock(state) ? 'align' : 'approach';
            if (result === 'hit') return 'landed';
            return result === 'miss' ? 'missed' : 'launch';
        }
        if (result === 'hit') return state.mode === 'python' ? 'finished' : 'coded';
        if (result === 'miss') return 'revise';
        return loaded ? 'edited' : state.mode;
    }
    function render(state = flight.getState()) {
        const eligible = state.mode === 'flight' || (state.scenario === island && state.mode !== 'academy');
        const hidden = dismissed || !eligible;
        panel.hidden = hidden;
        reopen.hidden = !dismissed || !eligible;
        if (hidden) {
            waypoint.hidden = true;
            return;
        }
        const sceneGuide = state.mode === 'flight' && activities.kind !== 'dock';
        const preview = previews[sceneGuide ? state.scenario : island];
        thumbnail.hidden = !preview;
        if (preview && thumbnail.getAttribute('src') !== preview) thumbnail.src = preview;
        if (sceneGuide) {
            waypoint.hidden = true;
            activities.render(state);
            return;
        }
        activities.picker(state.mode === 'flight' && !active);
        const next = objective(state);
        // During an ordinary flight, accepting an invitation must not reset the aircraft.
        const needsTravel = state.scenario !== island;
        action.disabled = Boolean(run || activePythonSession) || (next === 'invite' &&
            (!scenario.querySelector('option[value="isola.json"]') || (needsTravel && (state.flying || !state.ready))));
        starter.disabled = Boolean(run || activePythonSession) || !state.ready;
        if (next === 'launch' || next === 'missed') action.disabled = el('manualTakeoff').disabled;
        if (next === 'align') action.disabled = el('manualLand').disabled;
        if (next === screen) return;
        screen = next;
        const [title, instruction, label] = views[next];
        el('dockObjective').textContent = t(title);
        el('dockInstruction').textContent = t(instruction);
        el('dockStage').textContent = t(active ? stages[state.mode] : 'Tropical Island · Coding lesson');
        panel.dataset.stage = active ? state.mode : 'invite';
        panel.dataset.objective = next;
        panel.classList.toggle('objective-complete', ['landed', 'coded', 'finished'].includes(next));
        action.hidden = !label;
        if (label) action.textContent = t(label);
        starter.hidden = next !== 'blockly' && next !== 'python';
        hint.hidden = !active || !state.ready;
        hint.open = false;
        const hints = {
            flight: 'The landing marks are beside the flat crate. Release the sticks or keys to hover before landing.',
            blockly: 'Try a walk block between take off and land. A distance of 40 moves the drone one metre.',
            python: 'Try forward_cm = 100 on one line and drone.move_forward(forward_cm) on the next. That moves the drone one metre.',
        };
        hint.querySelector('p').textContent = t(hints[state.mode]);
        el('dockFeedback').textContent = '';
        lastCue = '';
    }
    function resetStep() {
        loaded = false;
        result = screen = '';
        waypoint.hidden = true;
        render();
    }
    function hide() {
        activities.reset();
        remember(true);
        hint.open = false;
        render();
        reopen.focus();
    }
    reopen.addEventListener('click', () => {
        remember(false);
        screen = '';
        render();
        el('dockObjective').focus();
    });
    el('hideDockGuide').addEventListener('click', hide);
    el('activityChoice').addEventListener('change', () => {
        activities.select();
        active = false;
        resetStep();
    });
    starter.addEventListener('click', () => {
        if (loadStarter()) {
            loaded = true;
            result = '';
            render();
            if (flight.getState().mode === 'python') el('pythonSource').focus();
            else el('dockObjective').focus();
        }
    });
    action.addEventListener('click', () => {
        if (flight.getState().mode === 'flight' && activities.kind !== 'dock') {
            activities.act();
            return;
        }
        if (screen === 'invite' || screen === 'unavailable') {
            if (scenario.value !== island || screen === 'unavailable') {
                scenario.value = island;
                scenario.dispatchEvent(new Event('change'));
            }
            active = true;
            resetStep();
        } else if (screen === 'landed') flight.setMode('blockly');
        else if (screen === 'coded') flight.setMode('python');
        else if (screen === 'finished') {
            active = false;
            resetStep();
            hide();
        } else if (screen === 'align') el('manualLand').click();
        else if (screen === 'launch' || screen === 'missed') el('manualTakeoff').click();
        else if (screen === 'edited' || screen === 'revise') {
            el(flight.getState().mode === 'python' ? 'pythonRun' : 'runBtn').click();
        }
    });
    window.addEventListener('dronecommander:scenariochange', ({ detail }) => {
        activities.configure(detail);
        active = false;
        resetStep();
    });
    window.addEventListener('dronecommander:modechange', ({ detail }) => {
        activities.reset();
        if (detail.mode === 'academy') active = false;
        resetStep();
    });
    window.addEventListener('dronecommander:flightreset', () => { result = ''; render(); });
    window.addEventListener('dronecommander:flightstatus', ({ detail }) => render(detail));
    window.addEventListener('dronecommander:collision', () => { result = 'miss'; render(); });
    window.addEventListener('dronecommander:touchdown', ({ detail }) => {
        if (!active || detail.scenario !== island) return;
        result = aboveDock(detail) ? 'hit' : 'miss';
        render(detail);
    });
    window.addEventListener('dronecommander:flightframe', ({ detail }) => {
        if (detail.mode !== 'flight') return;
        if (panel.hidden || !active || !detail.flying || !detail.ready) {
            waypoint.hidden = true;
            return;
        }
        const dx = target.x / manualFlight.sceneUnitsPerMetre - detail.x;
        const dz = target.z / manualFlight.sceneUnitsPerMetre - detail.z;
        const bearing = Math.atan2(-dz, -dx) * 180 / Math.PI;
        const turn = ((bearing - detail.heading + 540) % 360) - 180;
        const distance = number(Math.hypot(dx, dz), 1);
        if (screen === 'approach') {
            const direction = Math.abs(turn) < 20 ? 'Dock ahead' : turn > 0 ? 'Turn right toward the dock' : 'Turn left toward the dock';
            const cue = t(direction) + ' · ' + distance + ' m';
            if (lastCue !== cue) el('dockInstruction').textContent = lastCue = cue;
        }
        projected.copy(target).project(camera);
        waypoint.hidden = Math.abs(projected.x) > .93 || Math.abs(projected.y) > .84 || Math.abs(projected.z) >= 1;
        if (!waypoint.hidden) {
            waypoint.style.left = (projected.x + 1) * 50 + '%';
            waypoint.style.top = (1 - projected.y) * 50 + '%';
        }
    });
}
