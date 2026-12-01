// Free Flight activities share the lesson card and the simulator's camera and recorder.
function createScenarioActivities(flight) {
    const el = id => document.getElementById(id);
    const { t } = DroneLocale;
    const choice = el('activityChoice'), dialog = el('photoRound');
    const primary = el('roundPrimary'), secondary = el('roundSecondary'), pinned = el('pinnedClue');
    const names = { gate: 'Fly through a gate', dock: 'Land on the island dock',
        photo: 'Mystery Photo', sculpture: 'Find the orange-and-blue sculpture' };
    const options = { 'campo.json': ['gate', 'dock'], 'citta.json': ['photo'],
        'metropoli.json': ['sculpture', 'photo'], 'isola.json': ['dock', 'photo'] };
    const briefs = {
        gate: 'Pick an orange-and-white gate. Record a pass under its bar, then change the approach in Blockly.',
        sculpture: 'Take a photo with the drone’s camera that shows both the sculpture and the wooden roof beside it.',
        photo: 'Make a picture clue for another pilot. Can they find where you took it?',
    };
    let kind = 'dock', phase = 'invite', available = [], previous = null;
    let clue = null, match = null, completedRounds = 0, priorView = null;
    let timed = false, elapsed = 0, since = null;
    let recording = false, ownsRecording = false, routeSaved = false;
    let lastCard = '';

    function stopClock() {
        if (since !== null) elapsed += performance.now() - since;
        since = null;
    }
    function syncClock() {
        stopClock();
        if (timed && (phase === 'search' || phase === 'compare') &&
            !document.hidden && document.hasFocus()) since = performance.now();
    }
    function timeText() {
        const seconds = Math.floor((elapsed + (since === null ? 0 : performance.now() - since)) / 1000);
        return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }
    window.addEventListener('blur', stopClock);
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', syncClock);

    function setView(value) {
        el('flightCamera').value = value;
        el('flightCamera').dispatchEvent(new Event('change'));
    }
    function closeDialog() { if (dialog.open) dialog.close(); }
    function unpin() {
        pinned.hidden = true;
        pinned.querySelector('canvas')?.remove();
        el('sceneExtra').removeAttribute('aria-pressed');
    }
    function clearPictures() {
        unpin();
        clue = match = null;
        for (const figure of [el('clueFigure'), el('matchFigure')]) figure.querySelector('div').replaceChildren();
    }
    function reset() {
        closeDialog();
        clearPictures();
        if (priorView !== null && el('flightCamera').value === 'fpv') setView(priorView);
        priorView = null;
        if (ownsRecording && el('routeRecorder').hasAttribute('data-recording')) el('recordRoute').click();
        ownsRecording = recording = routeSaved = timed = false;
        stopClock();
        elapsed = completedRounds = 0;
        previous = null;
        phase = 'invite';
        lastCard = '';
        el('timeSearch').checked = el('recordSearch').checked = false;
        el('sceneExtra').hidden = el('searchTime').hidden = true;
        el('dockFeedback').textContent = '';
    }
    function configure(file) {
        reset();
        available = options[file] || [];
        choice.replaceChildren(...available.map(value => new Option(t(names[value]), value)));
        kind = available[0] || 'dock';
    }
    function select() {
        reset();
        kind = choice.value;
    }
    function picker(show) {
        el('activityPicker').hidden = !show || available.length < 2;
    }
    function beginRecording() {
        if (el('routeRecorder').hasAttribute('data-recording')) {
            recording = true;
            return;
        }
        if (el('recordRoute').disabled) return;
        el('recordRoute').click();
        ownsRecording = recording = el('routeRecorder').hasAttribute('data-recording');
    }
    function reviewFigure(id, canvas) {
        const figure = el(id);
        figure.hidden = !canvas;
        const container = figure.querySelector('div');
        if (canvas) container.replaceChildren(canvas);
        else container.replaceChildren();
    }
    function openDialog(title, instruction, yes, no, first, second) {
        unpin();
        el('roundHeading').textContent = t(title);
        el('roundInstruction').textContent = instruction;
        primary.textContent = t(yes);
        secondary.hidden = !no;
        if (no) secondary.textContent = t(no);
        reviewFigure('clueFigure', first);
        reviewFigure('matchFigure', second);
        el('timeOption').hidden = phase !== 'handover' || completedRounds === 0;
        el('recordOption').hidden = phase !== 'handover';
        clearFlightInput();
        if (!dialog.open) dialog.showModal();
        primary.focus();
    }
    function handover() {
        phase = 'handover';
        stopClock();
        timed = false;
        elapsed = 0;
        openDialog('Pass the controls', t('The finder starts at the launch pad. Study the clue, then start searching.'),
            'Start search', 'Leave activity', clue);
    }
    function capture() {
        try {
            const picture = captureDronePhoto(640, 480);
            picture.setAttribute('role', 'img');
            picture.setAttribute('aria-label', t('Onboard camera photo'));
            return picture;
        } catch {
            el('dockFeedback').textContent = t('Camera unavailable. Try taking the photo again.');
            return null;
        }
    }
    function change(next) { phase = next; lastCard = ''; }
    function finish() {
        stopClock();
        completedRounds++;
        phase = 'result';
        const result = timed ? t('Search time') + ' · ' + timeText() :
            t('Compare the landmarks in both pictures. What gave the spot away?');
        const next = recording || routeSaved ? 'Continue to coding' : 'Back to flying';
        openDialog('You found the viewpoint!', result, 'Swap roles', next, clue, match);
    }
    function swap() {
        closeDialog();
        resetRound();
        flight.reset();
        change('maker');
    }
    function resetRound() {
        clearPictures();
        timed = ownsRecording = recording = routeSaved = false;
        stopClock();
        elapsed = 0;
    }
    function start() {
        if (kind === 'gate') {
            change('gate');
            beginRecording();
        } else {
            priorView = el('flightCamera').value;
            setView('fpv');
            change(kind === 'photo' ? 'maker' : 'inspect');
            if (kind === 'sculpture') beginRecording();
        }
    }
    function act(extra = false) {
        const state = flight.getState();
        if (state.mode !== 'flight' || !state.ready) return;
        if (phase === 'invite') start();
        else if (phase === 'maker' || phase === 'inspect') {
            const photo = capture();
            if (!photo) return;
            clue = photo;
            const inspect = phase === 'inspect';
            phase = inspect ? 'inspectReview' : 'review';
            openDialog(inspect ? 'Inspect your picture' : 'Keep this clue?', t(inspect ?
                'Can you see both the sculpture and the wooden roof in your photo?' : 'Leave enough of a landmark for your friend to recognize.'),
                inspect ? 'Yes, I see both' : 'Hand over', 'Retake photo', clue);
        } else if (phase === 'search') {
            if (extra) {
                if (pinned.hidden) {
                    pinned.append(clue);
                    pinned.hidden = false;
                } else unpin();
            } else {
                match = capture();
                if (!match) return;
                phase = 'compare';
                openDialog('Compare views', t('Clue maker, do these views show the same spot?'),
                    'That’s the spot', 'Keep searching', clue, match);
            }
        } else if (phase === 'gate' && !state.flying) el('manualTakeoff').click();
        else if (phase === 'result' && extra) swap();
        else if (['passed', 'inspected', 'result'].includes(phase)) {
            if (state.flying) el('manualLand').click();
            else if (routeSaved && !el('routeBlocks').hidden) el('routeBlocks').click();
            else if (phase === 'result') swap();
            else { reset(); start(); }
        }
        render(flight.getState());
    }

    primary.addEventListener('click', () => {
        if (phase === 'review') {
            handover();
            flight.reset();
        } else if (phase === 'handover') {
            closeDialog();
            if (el('recordSearch').checked) beginRecording();
            change('search');
            timed = completedRounds > 0 && el('timeSearch').checked;
            syncClock();
        } else if (phase === 'compare') finish();
        else if (phase === 'result') swap();
        else if (phase === 'inspectReview') { closeDialog(); change('inspected'); }
        else closeDialog();
        render(flight.getState());
    });
    function back() {
        closeDialog();
        if (phase === 'handover' || (phase === 'result' && !recording && !routeSaved)) reset();
        else if (phase === 'result') clearPictures();
        else if (phase === 'review') change('maker');
        else if (phase === 'inspectReview') change('inspect');
        else if (phase === 'compare') { match = null; change('search'); }
        render(flight.getState());
    }
    secondary.addEventListener('click', back);
    dialog.addEventListener('cancel', event => { event.preventDefault(); back(); });
    el('sceneExtra').addEventListener('click', () => act(true));

    function render(state) {
        if (kind === 'dock' || state.mode !== 'flight') return;
        const saved = routeSaved && !el('routeBlocks').hidden;
        const searchDone = phase === 'result';
        const endAction = state.flying ? 'Land' : saved ? 'Open as blocks' : searchDone ? 'Swap roles' : 'Try again';
        const extra = phase === 'search' ? (pinned.hidden ? 'View clue' : 'Hide clue') :
            searchDone && endAction !== 'Swap roles' ? 'Swap roles' : '';
        const views = {
            invite: [names[kind], briefs[kind], kind === 'photo' ? 'Start game' :
                state.flying ? 'Start activity' : 'Record my flight'],
            gate: ['Fly through a gate', 'Follow the painted chevrons. Pass between the uprights and below the bar.', state.flying ? '' : 'Take off'],
            passed: ['Gate cleared!', recording || saved ?
                'Land to save the pass. Open it as blocks and change your approach distance.' :
                'Try another pass from the launch pad to record it for Blockly.', endAction],
            maker: ['Make a clue for your friend', state.scenario === 'citta.json' ?
                'Frame a detail near the striped kiosk, fountain or bus shelter.' : 'Frame a recognizable detail with the onboard camera.', 'Take clue photo'],
            search: ['Find the viewpoint', 'Fly, hover or land. Compare your camera view when you think you have found it.', 'Compare view'],
            result: ['Viewpoint found!', 'Land and open the finder’s route as blocks. Change a turn and predict the new view.', endAction],
            inspect: ['Find the orange-and-blue sculpture', 'Fly to the western plaza. Move until you can see the sculpture and the wooden roof together.', 'Take photo'],
            inspected: ['Inspection complete', recording || saved ?
                'Land and open your route as blocks. Change a turn to photograph a second angle.' :
                'Try another angle. Start from the launch pad to record the next flight.', endAction],
        };
        const view = views[phase];
        if (!view) return; // The handover or photo review dialog owns the instructions.
        const [title, instruction, label] = view;
        el('dockAction').disabled = !state.ready || ['taking-off','landing','collision'].includes(state.phase);
        el('sceneExtra').disabled = !state.ready;
        const timer = el('searchTime');
        timer.hidden = !timed || !['search','result'].includes(phase);
        if (!timer.hidden && timer.textContent !== timeText()) timer.textContent = timeText();
        const card = [kind, phase, instruction, label, extra].join('|');
        if (card === lastCard) return;
        lastCard = card;
        el('dockLesson').dataset.stage = phase === 'invite' ? 'invite' : 'flight';
        el('dockLesson').dataset.objective = phase;
        el('dockLesson').classList.toggle('objective-complete', ['passed', 'inspected', 'result'].includes(phase));
        el('dockStage').textContent = el('scenarioSelect').selectedOptions[0]?.text || t('Free Flight');
        el('dockObjective').textContent = t(title);
        el('dockInstruction').textContent = t(instruction);
        el('dockAction').hidden = !label;
        if (label) el('dockAction').textContent = t(label);
        el('sceneExtra').hidden = !extra;
        if (phase === 'search') el('sceneExtra').setAttribute('aria-pressed', String(!pinned.hidden));
        if (extra) el('sceneExtra').textContent = t(extra);
        el('dockHint').hidden = el('dockStarter').hidden = true;
        el('dockFeedback').textContent = '';
        picker(phase === 'invite');
    }
    window.addEventListener('dronecommander:flightframe', ({ detail }) => {
        if (kind !== 'gate' || phase !== 'gate') return;
        if (detail.mode === 'flight' && detail.ready && detail.phase === 'flying' && !detail.collided) {
            if (previous && FlightAcademy.passedAnyGate(previous, detail)) change('passed');
            previous = detail;
        } else previous = null;
    });
    window.addEventListener('dronecommander:flightreset', () => {
        previous = null;
        if (phase === 'search' || phase === 'compare') {
            recording = ownsRecording = routeSaved = false;
            match = null;
            handover();
        }
        if (phase === 'passed') change('gate');
    });
    window.addEventListener('dronecommander:collision', () => { previous = null; });
    window.addEventListener('dronecommander:routefinished', ({ detail }) => {
        if (recording) routeSaved = detail.completed;
        recording = ownsRecording = false;
    });
    return { get kind() { return kind; }, configure, select, picker, act, render, reset };
}
