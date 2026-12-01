(() => {
    const isNode = typeof module === 'object' && module.exports;
    const { defaultKeyboardBindings, defaultGamepadBindings } = isNode
        ? require('./manual-flight.js')
        : manualFlight;
    const { t } = isNode ? require('./localization.js').createLocale('en') : DroneLocale;
    const storageKey = 'droneCommanderControls';
    const keyboardActions = {
        up: 'Climb', down: 'Descend', yawLeft: 'Yaw left', yawRight: 'Yaw right',
        forward: 'Forward', backward: 'Back', left: 'Strafe left', right: 'Strafe right',
    };
    const gamepadActions = { right: 'Strafe', up: 'Climb', forward: 'Forward', yaw: 'Yaw' };
    const axisNames = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y'];
    const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
    const allowedKey = code => typeof code === 'string' &&
        /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(Up|Down|Left|Right))$/.test(code);
    const allowedAxis = axis => Number.isInteger(axis) && axis >= 0 && axis < axisNames.length;
    const keyLabel = code => arrows[code] || code.replace(/^(Key|Digit|Numpad)/, prefix => prefix === 'Numpad' ? 'Num ' : '');

    function loadSettings(json, touchDefault) {
        let saved;
        try {
            saved = JSON.parse(json);
        } catch {
            // Older or damaged settings can be replaced with defaults.
        }
        const keyboard = Object.fromEntries(Object.keys(keyboardActions).map(action =>
            [action, saved?.keyboard?.[action]]
        ));
        const keyCodes = Object.values(keyboard);
        const gamepad = Object.fromEntries(Object.keys(gamepadActions).map(action => {
            const binding = saved?.gamepad?.[action];
            return [action, { axis: binding?.axis, reverse: binding?.reverse }];
        }));
        const gamepadValues = Object.values(gamepad);
        const validGamepad = gamepadValues.every(({ axis, reverse }) =>
            allowedAxis(axis) && typeof reverse === 'boolean'
        ) && new Set(gamepadValues.map(({ axis }) => axis)).size === gamepadValues.length;
        return {
            touch: typeof saved?.touch === 'boolean' ? saved.touch : touchDefault,
            keyboard: keyCodes.every(allowedKey) && new Set(keyCodes).size === keyCodes.length
                ? keyboard : defaultKeyboardBindings,
            gamepad: validGamepad ? gamepad : defaultGamepadBindings,
        };
    }

    function remapKey(bindings, action, code) {
        if (!Object.hasOwn(keyboardActions, action) || !allowedKey(code) || bindings[action] === code) return bindings;
        const match = Object.keys(bindings).find(key => bindings[key] === code);
        const result = { ...bindings, [action]: code };
        if (match) result[match] = bindings[action];
        return result;
    }

    function remapAxis(bindings, action, axis) {
        if (!Object.hasOwn(gamepadActions, action) || !allowedAxis(axis) || bindings[action].axis === axis) return bindings;
        const match = Object.keys(bindings).find(key => bindings[key].axis === axis);
        const result = { ...bindings, [action]: { ...bindings[action], axis } };
        if (match) result[match] = { ...bindings[match], axis: bindings[action].axis };
        return result;
    }

    function stickVector(deltaX, deltaY, radius) {
        const distance = Math.hypot(deltaX, deltaY);
        const deadZone = 0.12;
        if (!(radius > 0) || !Number.isFinite(distance) || distance <= radius * deadZone) return { x: 0, y: 0 };
        const proportion = (Math.min(distance / radius, 1) - deadZone) / (1 - deadZone);
        return { x: proportion * deltaX / distance, y: proportion * deltaY / distance };
    }

    function mount({ settingsRoot, touchRoot, canPilot, isManual, onChange }) {
        if (!settingsRoot || !touchRoot) return null;
        const touchDefault = window.matchMedia('(pointer: coarse)').matches;
        let saved;
        try {
            saved = window.localStorage.getItem(storageKey);
        } catch {
            // Flight controls can work without browser storage.
        }
        let settings = loadSettings(saved, touchDefault);
        let capturing = null;
        let keyCodes;
        const controlsDocument = settingsRoot.ownerDocument;

        function element(parent, tag, { text, className } = {}) {
            const node = controlsDocument.createElement(tag);
            if (text) node.textContent = t(text);
            if (className) node.className = className;
            parent.append(node);
            return node;
        }

        const details = element(settingsRoot, 'details');
        const summary = element(details, 'summary', { text: 'Controls' });
        const panel = element(details, 'div', { className: 'flight-control-options' });
        const touchLabel = element(panel, 'label', { className: 'flight-touch-option' });
        const touchCheckbox = element(touchLabel, 'input');
        touchCheckbox.type = 'checkbox';
        element(touchLabel, 'span', { text: 'Show touch sticks' });
        const instructions = element(panel, 'p', { text: 'Choose a key or an axis to change its assignment. Assignments in use swap. Centre sticks after changes.' });
        instructions.className = 'flight-control-instructions';
        const keyboardGroup = element(panel, 'fieldset');
        element(keyboardGroup, 'legend', { text: 'Keyboard' });
        const keyboardRows = element(keyboardGroup, 'div', { className: 'flight-key-settings' });
        const keys = {};
        for (const [action, label] of Object.entries(keyboardActions)) {
            const row = element(keyboardRows, 'div', { className: 'flight-key-setting' });
            element(row, 'span', { text: label });
            const button = element(row, 'button');
            button.type = 'button';
            keys[action] = button;
            button.addEventListener('click', () => {
                capturing = action;
                render();
            });
            button.addEventListener('blur', () => {
                if (capturing === action) {
                    capturing = null;
                    render();
                }
            });
            button.addEventListener('keydown', event => {
                if (capturing !== action) return;
                if (event.code === 'Escape') {
                    event.stopPropagation();
                    capturing = null;
                    render();
                    return;
                }
                if (!allowedKey(event.code) || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
                event.preventDefault();
                event.stopPropagation();
                capturing = null;
                update({ ...settings, keyboard: remapKey(settings.keyboard, action, event.code) });
            });
        }

        const gamepadGroup = element(panel, 'fieldset');
        element(gamepadGroup, 'legend', { text: 'Standard gamepad' });
        const gamepadRows = {};
        for (const [action, label] of Object.entries(gamepadActions)) {
            const row = element(gamepadGroup, 'div', { className: 'flight-axis-setting' });
            element(row, 'span', { text: label });
            const select = element(row, 'select');
            select.setAttribute('aria-label', t('{action} axis', { action: t(label) }));
            axisNames.forEach((name, axis) => {
                element(select, 'option', { text: name }).value = String(axis);
            });
            const reverseLabel = element(row, 'label');
            const reverse = element(reverseLabel, 'input');
            reverse.type = 'checkbox';
            reverse.setAttribute('aria-label', t('Reverse {action} axis', { action: t(label).toLowerCase() }));
            element(reverseLabel, 'span', { text: 'Reverse' });
            gamepadRows[action] = { select, reverse };
            select.addEventListener('change', () => {
                update({ ...settings, gamepad: remapAxis(settings.gamepad, action, Number(select.value)) });
            });
            reverse.addEventListener('change', () => update({
                ...settings,
                gamepad: { ...settings.gamepad, [action]: { ...settings.gamepad[action], reverse: reverse.checked } },
            }));
        }

        const footer = element(panel, 'div', { className: 'flight-control-footer' });
        const restore = element(footer, 'button', { text: 'Restore defaults' });
        restore.type = 'button';
        const finish = element(footer, 'button', { text: 'Done' });
        finish.type = 'button';
        finish.addEventListener('click', closeSettings);
        details.addEventListener('keydown', event => {
            if (event.code === 'Escape' && details.open) closeSettings();
        });
        restore.addEventListener('click', () => update(loadSettings(null, touchDefault)));
        touchCheckbox.addEventListener('change', () => update({ ...settings, touch: touchCheckbox.checked }));
        details.addEventListener('toggle', () => {
            capturing = null;
            render();
            onChange();
        });

        const left = createStick('Yaw / climb');
        const right = createStick('Strafe / forward');

        function createStick(label) {
            const wrapper = element(touchRoot, 'div', { className: 'flight-touch-stick' });
            const pad = element(wrapper, 'div', { className: 'flight-touch-stick-pad' });
            const knob = element(pad, 'div', { className: 'flight-touch-stick-knob' });
            element(wrapper, 'span', { text: label });
            let pointer = null;
            let originX = 0;
            let originY = 0;
            let axes = { x: 0, y: 0 };

            function clear() {
                const activePointer = pointer;
                pointer = null;
                axes = { x: 0, y: 0 };
                knob.style.transform = '';
                if (activePointer !== null && pad.hasPointerCapture(activePointer)) {
                    pad.releasePointerCapture(activePointer);
                }
            }

            pad.addEventListener('pointerdown', event => {
                if (event.button !== 0 || pointer !== null || details.open || !canPilot()) return;
                event.preventDefault();
                pad.setPointerCapture(event.pointerId);
                pointer = event.pointerId;
                originX = event.clientX;
                originY = event.clientY;
            });
            pad.addEventListener('pointermove', event => {
                if (event.pointerId !== pointer) return;
                if (!canPilot()) {
                    clear();
                    return;
                }
                const radius = pad.clientWidth * 0.36;
                axes = stickVector(event.clientX - originX, event.clientY - originY, radius);
                knob.style.transform = `translate(${axes.x * radius}px, ${axes.y * radius}px)`;
            });
            for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
                pad.addEventListener(type, event => {
                    if (event.pointerId === pointer) clear();
                });
            }
            return { clear, get active() { return pointer !== null; }, get axes() { return axes; } };
        }

        function closeSettings() {
            details.open = false;
            if (isManual()) summary.focus();
        }

        function update(next) {
            settings = next;
            try {
                window.localStorage.setItem(storageKey, JSON.stringify(settings));
            } catch {
                // Settings remain usable for the current session.
            }
            onChange();
            render();
        }

        function render() {
            keyCodes = new Set(Object.values(settings.keyboard));
            touchCheckbox.checked = settings.touch;
            touchRoot.hidden = !settings.touch || !isManual() || details.open;
            for (const [action, button] of Object.entries(keys)) {
                const text = capturing === action ? t('Press a key') : keyLabel(settings.keyboard[action]);
                button.textContent = text;
                button.setAttribute('aria-label', t('{action} key. {key}', { action: t(keyboardActions[action]), key: text }));
            }
            for (const [action, { select, reverse }] of Object.entries(gamepadRows)) {
                select.value = String(settings.gamepad[action].axis);
                reverse.checked = settings.gamepad[action].reverse;
            }
            const legend = controlsDocument.querySelectorAll('.key-guide kbd');
            Object.keys(keyboardActions).forEach((action, index) => {
                if (legend[index]) legend[index].textContent = keyLabel(settings.keyboard[action]);
            });
        }

        render();
        return {
            get blocked() { return details.open; },
            get keyboard() { return settings.keyboard; },
            get gamepad() { return settings.gamepad; },
            hasKey: code => keyCodes.has(code),
            clearTouch() {
                left.clear();
                right.clear();
            },
            touchControls() {
                if (!left.active && !right.active) return null;
                return {
                    right: right.axes.x,
                    forward: -right.axes.y,
                    up: -left.axes.y,
                    yaw: left.axes.x,
                };
            },
            updateMode() {
                if (!isManual()) closeSettings();
                render();
            },
        };
    }

    if (isNode) module.exports = { loadSettings, remapKey, remapAxis, stickVector };
    else window.droneCommanderControlSettings = { mount };
})();
