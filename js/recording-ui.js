(() => {
    const flight = window.droneCommanderFlight;
    const { t } = DroneLocale;
    const recorder = document.getElementById('routeRecorder');
    const status = document.getElementById('routeStatus');
    const record = document.getElementById('recordRoute');
    const blocks = document.getElementById('routeBlocks');
    const python = document.getElementById('routePython');
    const comparison = document.getElementById('routeComparison');
    const visible = comparison.querySelector('input');
    const key = 'droneCommanderRecordedFlightV1';
    let saved, attempt, line;

    function prepare(scenario, track) {
        if (typeof scenario !== 'string' || !AcademyGhost.isReplayTrack(track) ||
            track.some(point => point.slice(1, 4).some(n => Math.abs(n) > 10000))) {
            throw new Error('Invalid flight recording');
        }
        return { scenario, track, program: FlightRecording.compile(track, manualFlight.sceneUnitsPerMetre) };
    }
    try {
        const stored = JSON.parse(localStorage.getItem(key));
        if (stored) saved = prepare(stored.scenario, stored.track);
    } catch { /* An older or unavailable recording does not prevent a new flight. */ }

    function message(label) { status.textContent = t(label); }
    function refresh(state) {
        const canRecord = state.mode === 'flight' && state.ready && state.phase === 'grounded';
        const disabled = !attempt && !canRecord;
        if (record.disabled !== disabled) record.disabled = disabled;
        const hideEditors = Boolean(attempt) || !canRecord || saved?.scenario !== state.scenario;
        if (blocks.hidden !== hideEditors) blocks.hidden = python.hidden = hideEditors;
    }
    function endAttempt(completed = false) {
        attempt = null;
        recorder.removeAttribute('data-recording');
        record.textContent = t('Record from launch pad');
        refresh(flight.getState());
        window.dispatchEvent(new CustomEvent('dronecommander:routefinished', { detail: { completed } }));
    }
    function cancel() {
        if (!attempt) return;
        endAttempt();
        message('Recording canceled.');
    }
    record.addEventListener('click', () => {
        if (attempt) return cancel();
        const state = flight.getState();
        if (!state.ready || state.mode !== 'flight' || state.phase !== 'grounded') return;
        flight.reset();
        attempt = { scenario: state.scenario, samples: AcademyGhost.createReplayTrack(), elapsed: 0 };
        recorder.dataset.recording = '';
        record.textContent = t('Cancel recording');
        message('Recording. Take off and land to finish.');
        recorder.open = false;
        refresh(state);
    });
    window.addEventListener('dronecommander:flightphase', ({ detail: state }) => {
        if (!attempt || state.mode !== 'flight') return;
        if (state.phase === 'flying') {
            attempt.samples.record(0, state);
            attempt.airborne = true;
        } else if (state.phase === 'landing' && attempt.airborne) {
            // Keep the airborne endpoints. Each lab performs its own takeoff and landing.
            attempt.track = attempt.samples.finish(attempt.elapsed + .000001, state);
            attempt.airborne = false;
        } else if (state.phase === 'grounded' && attempt.track) {
            let completed = false;
            try {
                const { scenario, track } = attempt;
                saved = prepare(scenario, track);
                completed = true;
                try {
                    localStorage.setItem(key, JSON.stringify({ scenario, track }));
                    message('Route saved. Open it in a lab to edit and fly it.');
                } catch {
                    message('Route ready for this session. Browser storage is unavailable.');
                }
            } catch {
                message('This route is too complex. Try a shorter flight.');
            }
            endAttempt(completed);
            recorder.open = true;
        }
    });
    window.addEventListener('dronecommander:flightframe', ({ detail: state }) => {
        if (attempt && (!state.ready || state.scenario !== attempt.scenario)) cancel();
        if (attempt?.airborne && state.phase === 'flying') {
            attempt.elapsed += state.elapsed;
            if (attempt.elapsed >= 120) {
                cancel();
                message('Recording limit reached. Try a flight under two minutes.');
                recorder.open = true;
            } else attempt.samples.record(attempt.elapsed, state);
        }
        refresh(state);
    });
    window.addEventListener('dronecommander:collision', cancel);
    window.addEventListener('dronecommander:flightreset', cancel);

    function clearPath() {
        if (line) {
            scene.remove(line);
            line.geometry.dispose();
            line.material.dispose();
            line = null;
        }
        comparison.hidden = true;
    }
    function showPath() {
        clearPath();
        const points = saved.track.map(([, x, y, z]) =>
            new THREE.Vector3(x, y, z).multiplyScalar(manualFlight.sceneUnitsPerMetre));
        line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({ color: 0xad57e6 }));
        line.userData = { type: 'keep', noShadow: true, noCollision: true };
        scene.add(line);
        comparison.hidden = false;
        visible.checked = true;
    }
    visible.addEventListener('change', () => { if (line) line.visible = visible.checked; });
    const scenarioSelect = document.getElementById('scenarioSelect');
    scenarioSelect.addEventListener('change', () => {
        cancel();
        clearPath();
        recorder.open = false;
        message(saved?.scenario === scenarioSelect.value
            ? 'Route saved. Open it in a lab to edit and fly it.'
            : 'Start at the launch pad, fly a route, then land to save it.');
        refresh(flight.getState());
    });
    window.addEventListener('dronecommander:modechange', () => {
        clearPath();
        recorder.open = false;
        refresh(flight.getState());
    });

    function openProgram(mode) {
        const state = flight.getState();
        if (!saved || attempt || state.mode !== 'flight' || !state.ready ||
            state.phase !== 'grounded' || state.scenario !== saved.scenario) return;
        if (mode === 'blockly') {
            const hasWork = workspace.getAllBlocks(false).some(b => b.type !== 'start_block');
            if (hasWork && !confirm(t('Replace your Blockly program with this flight?'))) return;
            if (!loadWorkspaceFromXmlText(saved.program.xml, false)) {
                message('Could not open this Blockly program.');
                return;
            }
            setProgramName('flight-' + saved.scenario.replace(/\.json$/, ''));
            saveProgramToLocalStorage();
            __droneCommanderUpdateVariables([]);
        } else {
            const source = document.getElementById('pythonSource');
            if (source.value.trim() && source.value !== saved.program.python &&
                !confirm(t('Replace your Python script with this flight?'))) return;
            source.value = saved.program.python;
            source.dispatchEvent(new Event('input'));
            document.getElementById('pythonStatus').textContent = t(saved.program.shortMoves
                ? 'Route loaded. Python skips movements under 20 cm. Compare with the recorded path.'
                : 'Route loaded. Compare your flight with the recorded path.');
        }
        flight.setMode(mode);
        showPath();
    }
    blocks.addEventListener('click', () => openProgram('blockly'));
    python.addEventListener('click', () => openProgram('python'));
})();
