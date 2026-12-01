// Own the editor and lesson UI. Flight commands still go through the shared
// simulator controller and its mode/session checks.
(() => {
    const flight = window.droneCommanderFlight;
    const { t, error: translateError } = DroneLocale;
    const academyPanel = document.getElementById('academyPanel');
    const pythonPanel = document.getElementById('pythonPanel');
    const source = document.getElementById('pythonSource');
    const runButton = document.getElementById('pythonRun');
    const stopButton = document.getElementById('pythonStop');
    const status = document.getElementById('pythonStatus');
    const output = document.getElementById('pythonOutput');
    const exampleSelect = document.getElementById('pythonExample');
    const exampleButton = document.getElementById('pythonLoadExample');
    const framePreview = document.getElementById('pythonCameraFrame');
    const frameCanvas = document.getElementById('pythonCameraPixels');
    const frameCaption = document.getElementById('pythonCameraCaption');
    const scenario = document.getElementById('scenarioSelect');
    const field = 'campo.json';
    const scriptKey = 'droneCommanderPythonScript';
    const visionExamples = {
        marker: 'examples/python-detect-marker.py',
        line: 'examples/python-follow-line.py',
        landing: 'examples/python-land-on-marker.py'
    };
    let activeRun;
    let exampleRequest = 0;

    const example = [
        'from djitellopy import Tello',
        '',
        'drone = Tello()',
        'drone.connect()',
        'drone.takeoff()',
        '',
        'for side in range(4):',
        '    drone.move_forward(100)',
        '    drone.rotate_clockwise(90)',
        '',
        'print(' + JSON.stringify(t('Height (cm):')) + ', drone.get_height())',
        'drone.land()',
        'drone.end()'
    ].join('\n');

    try {
        source.value = localStorage.getItem(scriptKey) ?? example;
    } catch {
        source.value = example;
    }
    source.addEventListener('input', () => {
        try {
            localStorage.setItem(scriptKey, source.value);
        } catch {
            // The editor can still run in contexts where storage is unavailable.
        }
    });
    const dockFeedback = document.getElementById('dockFeedback');
    document.getElementById('dockStarter').addEventListener('click', () => {
        const state = flight.getState();
        if (state.scenario !== 'isola.json' || !['python', 'blockly'].includes(state.mode)) return;
        if (activeRun || run || !state.ready) {
            dockFeedback.textContent = t('Wait for the simulator to be ready.');
            return;
        }
        if (state.mode === 'python') {
            if (source.value.trim() && !window.confirm(t('Replace your Python script with the dock starter?'))) return;
            source.value = ['from djitellopy import Tello', '', 'drone = Tello()', 'drone.connect()',
                'drone.takeoff()', '', '# ' + t('Write your route here.'), '', 'drone.land()', 'drone.end()'].join('\n');
            source.dispatchEvent(new Event('input'));
        } else {
            const hasWork = workspace.getAllBlocks(false).some(block => block.type !== 'start_block');
            if (hasWork && !window.confirm(t('Replace your Blockly program with the dock starter?'))) return;
            const xml = '<xml xmlns="https://developers.google.com/blockly/xml"><block type="start_block" x="20" y="20">' +
                '<next><block type="take_off"><next><block type="land"/></next></block></next></block></xml>';
            if (!loadWorkspaceFromXmlText(xml, false)) {
                dockFeedback.textContent = t('Could not open this Blockly program.');
                return;
            }
            setProgramName('island-dock');
            saveProgramToLocalStorage();
            __droneCommanderUpdateVariables([]);
        }
        dockFeedback.textContent = t('Starter loaded. Add your movements before landing.');
    });
    exampleButton.addEventListener('click', async () => {
        if (activeRun) return;
        const original = source.value;
        const choice = exampleSelect.value;
        try {
            const path = visionExamples[choice];
            let code = example;
            if (path) {
                const response = await fetch(path);
                if (!response.ok) throw new Error('The example could not be loaded.');
                code = (await response.text()).replace(/\bprint\("([^"]+)"/g, (_match, label) =>
                    'print(' + JSON.stringify(t(label)));
            }
            if (activeRun || flight.getState().mode !== 'python' ||
                source.value !== original || exampleSelect.value !== choice) return;
            source.value = code;
            source.dispatchEvent(new Event('input'));
            status.textContent = t(choice === 'square'
                ? 'Example loaded.'
                : 'Example loaded. Select Flight Field for the vision course.');
        } catch (error) {
            console.warn('Unable to load the Python example:', error);
            status.textContent = t('The example could not be loaded.');
        }
    });

    function refreshPython(state) {
        const existingRun = Boolean(activeRun);
        runButton.disabled = existingRun || !state?.ready || state.phase === 'collision';
        stopButton.disabled = !existingRun && !state?.flying;
        exampleButton.disabled = existingRun;
        exampleSelect.disabled = existingRun;
        source.readOnly = existingRun;
    }

    function stopScript(message) {
        const current = activeRun;
        activeRun = null;
        current?.controller.abort();
        current?.session.stop();
        status.textContent = t(message);
        refreshPython(flight.getState());
    }

    const movement = {
        move_forward: [0, 0, 1], move_back: [0, 0, -1],
        move_left: [-1, 0, 0], move_right: [1, 0, 0],
        move_up: [0, 1, 0], move_down: [0, -1, 0]
    };

    async function dispatch(session, { method, args }) {
        if (Object.hasOwn(movement, method)) {
            return session.command('move', ...movement[method].map(axis => axis * args[0] / 100));
        }
        switch (method) {
            case 'connect':
            case 'end':
                return;
            case 'takeoff':
            case 'land':
                return session.command(method);
            case 'rotate_clockwise':
                return session.command('turn', args[0]);
            case 'rotate_counter_clockwise':
                return session.command('turn', -args[0]);
            case 'send_rc_control': {
                const [right, forward, up, yaw] = args;
                return session.command('rc', right / 100, up / 100, forward / 100, yaw);
            }
            case 'get_height':
                return Math.round(session.getState().altitude * 100);
            case 'get_yaw': {
                const heading = session.getState().heading;
                return Math.round(heading > 180 ? heading - 360 : heading);
            }
            case 'get_battery':
                return 100;
            case 'get_frame': {
                session.getState();
                const [lens] = args;
                const frame = SimulatedCamera.capture(lens);
                const pixels = new Uint8ClampedArray(frame.pixels.buffer);
                frameCanvas.getContext('2d').putImageData(new ImageData(pixels, frame.width, frame.height), 0, 0);
                frameCaption.textContent = t(lens === 'down' ? 'Downward camera' : 'Forward camera');
                framePreview.hidden = false;
                return frame;
            }
            case 'print':
                output.append(args.join(' ') + '\n');
                output.hidden = false;
                return;
            default:
                throw new Error('Unsupported simulator command');
        }
    }

    runButton.addEventListener('click', async () => {
        if (activeRun) return;
        let session;
        try {
            session = flight.startPython();
        } catch (error) {
            status.textContent = translateError(error);
            return;
        }
        const controller = new AbortController();
        const current = { session, controller };
        activeRun = current;
        status.textContent = t('Running…');
        output.textContent = '';
        output.hidden = true;
        framePreview.hidden = true;
        refreshPython(flight.getState());
        try {
            await window.DronePython.run(source.value, command => dispatch(session, command), {
                signal: controller.signal
            });
            if (activeRun !== current) return;
            session.finish();
            status.textContent = t('Script complete.');
        } catch (error) {
            if (activeRun !== current) return;
            activeRun = null;
            session.stop();
            status.textContent = translateError(error);
            refreshPython(flight.getState());
        } finally {
            if (activeRun === current) {
                activeRun = null;
                refreshPython(flight.getState());
            }
        }
    });

    stopButton.addEventListener('click', () => {
        if (activeRun) {
            stopScript('Script stopped. Aircraft reset.');
        } else {
            flight.reset();
            status.textContent = t('Aircraft reset.');
        }
    });

    window.droneCommanderAcademy = window.FlightAcademy.mount(academyPanel, {
        async onStart() {
            return new Promise(resolve => {
                let preparingField = false;
                function finish(ready) {
                    clearTimeout(timeout);
                    window.removeEventListener('dronecommander:flightframe', check);
                    window.removeEventListener('dronecommander:modechange', check);
                    resolve(ready);
                }
                function check() {
                    const state = flight.getState();
                    if (state.mode !== 'academy') {
                        finish(false);
                        return;
                    }
                    if (!preparingField) {
                        if (!scenario.querySelector('option[value="campo.json"]')) return;
                        preparingField = true;
                        if (scenario.value !== field) {
                            scenario.value = field;
                            scenario.dispatchEvent(new Event('change'));
                            return;
                        }
                        if (state.phase === 'unavailable') {
                            loadScenario(field);
                            return;
                        }
                    }
                    if (state.phase === 'unavailable' || scenario.value !== field) {
                        finish(false);
                    } else if (state.ready && state.scenario === field) {
                        flight.reset();
                        finish(true);
                    }
                }
                const timeout = setTimeout(() => finish(false), 15000);
                window.addEventListener('dronecommander:flightframe', check);
                window.addEventListener('dronecommander:modechange', check);
                check();
            });
        },
        async onBlockly(path) {
            const request = ++exampleRequest;
            const feedback = academyPanel.querySelector('.academy-feedback');
            try {
                const response = await fetch(path);
                if (!response.ok) throw new Error('The example could not be loaded.');
                const xml = await response.text();
                if (request !== exampleRequest || flight.getState().mode !== 'academy') return;
                const hasProgram = workspace.getAllBlocks(false).some(block => block.type !== 'start_block');
                if (hasProgram && !window.confirm(t('Replace the current Blockly program with this example?'))) return;
                if (!loadWorkspaceFromXmlText(xml, false)) throw new Error('The example could not be opened.');
                setProgramName(path.split('/').pop());
                saveProgramToLocalStorage();
                __droneCommanderUpdateVariables([]);
                if (scenario.value !== field) {
                    scenario.value = field;
                    scenario.dispatchEvent(new Event('change'));
                }
                flight.setMode('blockly');
            } catch (error) {
                if (request === exampleRequest) feedback.textContent = translateError(error);
            }
        }
    });

    academyPanel.addEventListener('change', () => { exampleRequest++; });
    window.addEventListener('dronecommander:modechange', ({ detail }) => {
        dockFeedback.textContent = '';
        document.getElementById('dockHint').open = false;
        exampleRequest++;
        academyPanel.hidden = detail.mode !== 'academy';
        pythonPanel.hidden = detail.mode !== 'python';
        if (detail.mode !== 'academy') window.droneCommanderAcademy.reset();
        if (detail.mode !== 'python' && activeRun) stopScript('Script stopped.');
        if (detail.mode === 'python') refreshPython(flight.getState());
    });
    window.addEventListener('dronecommander:flightframe', ({ detail }) => {
        if (detail.mode === 'python') refreshPython(detail);
    });
    window.addEventListener('dronecommander:flightreset', ({ detail }) => {
        if (!activeRun) return;
        const current = activeRun;
        activeRun = null;
        current.controller.abort();
        status.textContent = t(detail.reason === 'focus-lost'
            ? 'Script interrupted because the window lost focus. Aircraft reset.'
            : 'Script stopped. Aircraft reset.');
        refreshPython(detail);
    });
    window.addEventListener('dronecommander:collision', () => {
        if (!activeRun) return;
        const current = activeRun;
        activeRun = null;
        current.controller.abort();
        status.textContent = t('Collision. Automatic simulated landing.');
    });
})();
