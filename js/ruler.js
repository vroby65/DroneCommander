// Display-only measurements in the main Three.js viewer.
// One simulator step is one scene unit; scene X/Z are horizontal and Y is up.
const measurementRuler = (() => {
    const button = document.getElementById('rulerToggle');
    const undo = document.getElementById('rulerUndo');
    const clear = document.getElementById('rulerClear');
    const controls = document.getElementById('rulerControls');
    const details = document.getElementById('rulerDetails');
    const summary = details.querySelector('summary');
    const list = details.querySelector('ol');
    const svg = document.getElementById('rulerOverlay');
    const previewPanel = document.getElementById('droneCameraPanel');
    const raycaster = new THREE.Raycaster();
    const cursor = new THREE.Vector2();
    const projected = new THREE.Vector3();
    const previewDot = makeSvg('circle', {r: 6, class: 'ruler-preview'});
    const labels = {
        en: ['Ruler', 'Undo point', 'Clear', 'Measurement details', 'Plan', 'Δheight', '3D'],
        it: ['Righello', 'Annulla punto', 'Cancella', 'Dettagli misure', 'In pianta', 'Δquota', '3D'],
        fr: ['Règle', 'Annuler le point', 'Effacer', 'Détails des mesures', 'Horizontale', 'Δhauteur', '3D'],
        de: ['Lineal', 'Punkt rückgängig', 'Löschen', 'Messdetails', 'Horizontal', 'ΔHöhe', '3D'],
        es: ['Regla', 'Deshacer punto', 'Borrar', 'Detalles de medida', 'Horizontal', 'Δaltura', '3D'],
        pt: ['Régua', 'Desfazer ponto', 'Limpar', 'Detalhes da medição', 'Horizontal', 'Δaltura', '3D'],
        ar: ['مسطرة', 'تراجع عن النقطة', 'مسح', 'تفاصيل القياس', 'أفقي', 'فرق الارتفاع', '٣D'],
        zh: ['标尺', '撤销点位', '清除', '测量详情', '水平', '高度差', '3D'],
        ko: ['자', '점 취소', '지우기', '측정 세부 정보', '수평', '높이 차', '3D'],
        ja: ['定規', '点を取り消す', '消去', '測定の詳細', '水平', '高低差', '3D']
    };
    const stepUnits = {
        en: ['step', 'steps'],
        it: ['passo', 'passi'],
        fr: ['pas', 'pas'],
        de: ['Schritt', 'Schritte'],
        es: ['paso', 'pasos'],
        pt: ['passo', 'passos'],
        ar: ['خطوة', 'خطوة', 'خطوتان', 'خطوات'],
        zh: ['步', '步'],
        ko: ['걸음', '걸음'],
        ja: ['歩', '歩']
    };
    const turns = {
        en: ['Turn from previous leg', 'right', 'left', 'straight', 'U-turn', 'Turn from starting heading'],
        it: ['Svolta dal tratto precedente', 'a destra', 'a sinistra', 'dritto', 'inversione', 'Svolta dall’orientamento di partenza'],
        fr: ['Virage depuis le segment précédent', 'à droite', 'à gauche', 'tout droit', 'demi-tour', 'Virage depuis le cap de départ'],
        de: ['Drehung zum vorherigen Abschnitt', 'nach rechts', 'nach links', 'geradeaus', 'Kehrtwende', 'Drehung ab Startausrichtung'],
        es: ['Giro desde el tramo anterior', 'a la derecha', 'a la izquierda', 'recto', 'media vuelta', 'Giro desde el rumbo inicial'],
        pt: ['Virada desde o trecho anterior', 'à direita', 'à esquerda', 'em frente', 'meia-volta', 'Virada desde a direção inicial'],
        ar: ['الانعطاف من المقطع السابق', 'يمينًا', 'يسارًا', 'مستقيمًا', 'انعطاف للخلف', 'الانعطاف من الاتجاه الابتدائي'],
        zh: ['相对上一段转向', '向右', '向左', '直行', '掉头', '相对起始朝向转向'],
        ko: ['이전 구간 기준 회전', '오른쪽', '왼쪽', '직진', '유턴', '출발 방향 기준 회전'],
        ja: ['前区間からの旋回', '右', '左', '直進', 'Uターン', '開始時の向きからの旋回']
    };
    let canvas;
    let active = false;
    let points = [];
    let startBearing = null;
    let segments = [];
    let press = null;
    let preview = null;
    let pointer = null;
    let hovering = false;
    let lastPick = -Infinity;
    let surfaceCount = -1;
    let surfaces = [];

    function makeSvg(tag, attrs = {}) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        return node;
    }

    function words() {
        return labels[document.documentElement.lang.split('-')[0]] || labels.en;
    }

    function format(value, signed = false) {
        const rounded = Math.round(Math.abs(value));
        const lang = document.documentElement.lang || 'en';
        const units = stepUnits[lang.split('-')[0]] || stepUnits.en;
        const unit = units[rounded === 1 ? 0 : rounded === 2 ? (units[2] ? 2 : 1) :
            (units[3] && rounded % 100 >= 3 && rounded % 100 <= 10 ? 3 : 1)];
        return (rounded ? (value < 0 ? '−' : signed ? '+' : '') : '') +
            new Intl.NumberFormat(lang).format(rounded) + ' ' + unit;
    }

    function getBearing(from, to) {
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        // Same absolute angle as the flight direction block: -X = 0°, -Z = 90°.
        return Math.hypot(dx, dz) < 1e-6 ? null :
            normalizeDegrees(Math.atan2(-dz, -dx) * 180 / Math.PI);
    }

    function degrees(value) {
        return value.toLocaleString(document.documentElement.lang || 'en', {maximumFractionDigits: 1}) + '°';
    }

    function describeTurn(previous, current, fromStart) {
        const [legLabel, right, left, straight, reverse, startLabel] =
            turns[document.documentElement.lang.split('-')[0]] || turns.en;
        const label = fromStart ? startLabel : legLabel;
        if (previous === null || current === null) return label + ': —';
        const delta = getShortestAngleDelta(previous, current);
        const magnitude = Math.round(Math.abs(delta) * 10) / 10;
        const direction = magnitude === 0 ? straight : magnitude === 180 ? reverse : delta > 0 ? right : left;
        return label + ': ' + degrees(magnitude) + ' ' + direction;
    }

    function describe(from, to, previous, fromStart) {
        const [, , , , plan, rise, length] = words();
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const horizontal = Math.hypot(dx, dz);
        const angle = getBearing(from, to);
        const bearing = angle === null ? '—' : degrees(Math.round(angle * 10) % 3600 / 10);
        return {
            angle,
            short: format(horizontal) + '  /  ' + bearing + '  /  ' + rise + ' ' + format(dy, true),
            full: plan + ': ' + format(horizontal) + ' · ∠ ' + bearing + ' · ' + length + ': ' +
                format(Math.hypot(dx, dy, dz)) + ' · ΔX: ' + format(dx, true) +
                ' · ΔZ: ' + format(dz, true) + ' · ' + rise + ': ' + format(dy, true) +
                ' · ' + describeTurn(previous, angle, fromStart)
        };
    }

    function syncControls() {
        const [title, back, erase, info] = words();
        button.title = title;
        button.setAttribute('aria-label', title);
        button.setAttribute('aria-pressed', String(active));
        undo.textContent = back;
        clear.textContent = erase;
        summary.textContent = info;
        controls.hidden = !active && points.length < 2;
        undo.disabled = points.length < 2;
        clear.disabled = !points.length;
        details.hidden = points.length < 2;
        if (canvas) canvas.classList.toggle('ruler-active', active);
        let previous = startBearing;
        let fromStart = true;
        segments.forEach((segment, i) => {
            const description = describe(points[i], points[i + 1], previous, fromStart);
            // A vertical leg has no bearing and does not change the last horizontal heading.
            if (description.angle !== null) {
                previous = description.angle;
                fromStart = false;
            }
            segment.label.textContent = (i + 1) + ': ' + description.short;
            segment.row.textContent = description.full;
        });
    }

    function captureStart() {
        points.push(drone.mesh.position.clone());
        // The direction shown in the simulator reverses the internal yaw sign.
        startBearing = normalizeDegrees(-drone.direction);
    }

    function setActive(next) {
        if (next && (!canvas || !drone || !drone.mesh)) return;
        active = next;
        if (active && !points.length) captureStart();
        press = preview = pointer = null;
        hovering = false;
        previewDot.style.display = 'none';
        syncControls();
    }

    function removeSegment() {
        const segment = segments.pop();
        segment.group.remove();
        segment.row.remove();
        points.pop();
    }

    function clearPoints() {
        while (segments.length) removeSegment();
        points = [];
        startBearing = null;
        if (active && drone && drone.mesh) captureStart();
        press = preview = pointer = null;
        hovering = false;
        details.open = false;
        previewDot.style.display = 'none';
        syncControls();
    }

    function reset() {
        setActive(false);
        clearPoints();
        surfaceCount = -1;
        surfaces = [];
    }

    function appendPoint(point) {
        if (!points.length || point.distanceToSquared(points[points.length - 1]) < 0.000001) return;
        points.push(point.clone());
        const group = makeSvg('g');
        const line = makeSvg('line', {class: 'ruler-line'});
        const start = makeSvg('circle', {r: 4, class: 'ruler-point'});
        const end = makeSvg('circle', {r: 4, class: 'ruler-point'});
        const label = makeSvg('text', {class: 'ruler-label'});
        group.append(line, start, end, label);
        svg.insertBefore(group, previewDot);
        const row = document.createElement('li');
        row.dir = 'auto';
        list.append(row);
        segments.push({group, line, start, end, label, row});
        syncControls();
    }

    function pick(x, y) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height || x < rect.left || x >= rect.right ||
            y < rect.top || y >= rect.bottom) return null;
        if (previewPanel.style.display !== 'none') {
            const inset = previewPanel.getBoundingClientRect();
            if (x >= inset.left && x < inset.right && y >= inset.top && y < inset.bottom) return null;
        }
        cursor.set(2 * (x - rect.left) / rect.width - 1, 1 - 2 * (y - rect.top) / rect.height);
        raycaster.setFromCamera(cursor, camera);
        // Some visible roofs use bounds rather than meshes for flight collision.
        // Pick the actual rendered surfaces without borrowing the collision list.
        if (scene.children.length !== surfaceCount) {
            surfaceCount = scene.children.length;
            surfaces = [];
            scene.traverse(obj => {
                if (obj.isMesh && obj.visible && !obj.userData.noCollision &&
                    (obj.userData.ground || obj.userData.type === 'scenario' || obj.userData.measureSurface)) {
                    surfaces.push(obj);
                }
            });
        }
        const hit = raycaster.intersectObjects(surfaces, false)[0];
        return hit ? hit.point : null;
    }

    function start() {
        canvas = renderer.domElement;
        svg.append(previewDot);
        previewDot.style.display = 'none';
        canvas.addEventListener('pointerdown', e => {
            if (!active || e.button !== 0 || !e.isPrimary) return;
            press = {id: e.pointerId, x: e.clientX, y: e.clientY};
        });
        document.addEventListener('pointermove', e => {
            if (!active || !e.isPrimary) return;
            if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.dragged = true;
            hovering = e.target === canvas && e.buttons === 0;
            pointer = hovering ? {x: e.clientX, y: e.clientY} : null;
        });
        document.addEventListener('pointerup', e => {
            if (!press || e.pointerId !== press.id || e.button !== 0) return;
            const click = !press.dragged && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 5;
            press = null;
            if (!active || !click || e.target !== canvas) return;
            const hit = pick(e.clientX, e.clientY);
            if (hit) appendPoint(hit);
            if (e.pointerType === 'mouse') {
                hovering = true;
                pointer = {x: e.clientX, y: e.clientY};
            }
        });
        canvas.addEventListener('pointerleave', () => { hovering = false; pointer = null; });
        document.addEventListener('pointercancel', () => { press = null; hovering = false; pointer = null; });
        window.addEventListener('blur', () => { press = null; hovering = false; pointer = null; });
        document.addEventListener('keydown', e => {
            if (!active || e.key !== 'Escape') return;
            e.preventDefault();
            setActive(false);
            button.focus();
        });
        button.addEventListener('click', () => setActive(!active));
        undo.addEventListener('click', () => {
            if (segments.length) removeSegment();
            syncControls();
        });
        clear.addEventListener('click', clearPoints);
        syncControls();
    }

    function screen(point, rect, overlay) {
        projected.copy(point).project(camera);
        if (!Number.isFinite(projected.z) || projected.z < -1 || projected.z > 1) return null;
        return {
            x: rect.left - overlay.left + (projected.x + 1) * rect.width / 2,
            y: rect.top - overlay.top + (1 - projected.y) * rect.height / 2
        };
    }

    function render() {
        if (!canvas || (!active && !segments.length)) return;
        const rect = canvas.getBoundingClientRect();
        const overlay = svg.getBoundingClientRect();
        const coords = points.map(point => screen(point, rect, overlay));
        segments.forEach(({group, line, start, end, label}, i) => {
            const a = coords[i], b = coords[i + 1];
            group.style.display = a && b ? '' : 'none';
            if (!a || !b) return;
            line.setAttribute('x1', a.x);
            line.setAttribute('y1', a.y);
            line.setAttribute('x2', b.x);
            line.setAttribute('y2', b.y);
            start.setAttribute('cx', a.x);
            start.setAttribute('cy', a.y);
            end.setAttribute('cx', b.x);
            end.setAttribute('cy', b.y);
            label.setAttribute('x', (a.x + b.x) / 2);
            label.setAttribute('y', (a.y + b.y) / 2 - 9);
        });
        // Throttle geometry picking; the graphic itself tracks the camera every frame.
        const now = performance.now();
        if (!active || !hovering || !pointer) {
            preview = null;
        } else if (now - lastPick >= 45) {
            preview = pick(pointer.x, pointer.y);
            lastPick = now;
        }
        const dot = preview && screen(preview, rect, overlay);
        previewDot.style.display = dot ? '' : 'none';
        if (dot) {
            previewDot.setAttribute('cx', dot.x);
            previewDot.setAttribute('cy', dot.y);
        }
    }

    return {start, reset, render, syncControls, isActive: () => active};
})();
