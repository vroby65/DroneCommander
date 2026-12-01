(() => {
    const italian = {
        'Mode': 'Modalità',
        'Free Flight': 'Volo libero',
        'Teach the drone to land on the dock': 'Insegna al drone ad atterrare sul pontile',
        'Find the four white corners at the far end of the timber dock. Land between them. Describe your route to a partner, then choose Blockly Lab to teach it to the drone.': 'Cerca i quattro angoli bianchi in fondo al pontile di legno. Atterra al centro. Descrivi il percorso a un compagno, poi apri il Laboratorio Blockly per insegnarlo al drone.',
        'Add movement blocks between take off and land. Blockly distances use scene units. Predict where you will land, run your program, then change one distance and try again.': 'Aggiungi i blocchi di movimento tra decollo e atterraggio. In Blockly le distanze si misurano in unità della scena. Prevedi dove atterrerai, esegui il programma, poi cambia una distanza e riprova.',
        'Write the same route between takeoff and landing. Name a distance forward_cm and use it in a move. Predict what will happen when you change it, then run again.': 'Scrivi lo stesso percorso tra decollo e atterraggio. Chiama una distanza forward_cm e usala in un movimento. Prevedi cosa accadrà cambiandola, poi esegui di nuovo il programma.',
        'Aim for the white corners first. For a tighter landing, try the flat crate beside them. Swap pilot and navigator after each attempt.': 'Punta prima agli angoli bianchi. Per un atterraggio di precisione, prova la cassa piatta accanto a loro. Scambiatevi i ruoli di pilota e navigatore dopo ogni tentativo.',
        'Show a hint': 'Mostra un suggerimento',
        'Where did it land compared with where you wanted it? Turn toward one landmark before moving. A walk block moves forward, just like drone.move_forward(forward_cm) in Python. One metre is 40 scene units or 100 centimetres.': 'Dove è atterrato rispetto al punto previsto? Gira verso un punto di riferimento prima di avanzare. Il blocco di avanzamento funziona come drone.move_forward(forward_cm) in Python. Un metro corrisponde a 40 unità della scena o 100 centimetri.',
        'Load starter': 'Carica la base',
        'Write your route here.': 'Scrivi qui il tuo percorso.',
        'Wait for the simulator to be ready.': 'Attendi che il simulatore sia pronto.',
        'Replace your Python script with the dock starter?': 'Sostituire lo script Python con la base per il pontile?',
        'Replace your Blockly program with the dock starter?': 'Sostituire il programma Blockly con la base per il pontile?',
        'Starter loaded. Add your movements before landing.': 'Base caricata. Aggiungi i movimenti prima dell’atterraggio.',
        'Flight recorder': 'Registratore di volo',
        'Start at the launch pad, fly a route, then land to save it.': 'Parti dalla base, vola e atterra per salvare il percorso.',
        'Record from launch pad': 'Registra dalla base',
        'Cancel recording': 'Annulla registrazione',
        'Recording canceled.': 'Registrazione annullata.',
        'Recording. Take off and land to finish.': 'Registrazione attiva. Decolla e atterra per terminare.',
        'Route saved. Open it in a lab to edit and fly it.': 'Percorso salvato. Aprilo in un laboratorio per modificarlo ed eseguirlo.',
        'Route ready for this session. Browser storage is unavailable.': 'Percorso pronto per questa sessione. Salvataggio nel browser non disponibile.',
        'This route is too complex. Try a shorter flight.': 'Percorso troppo complesso. Prova un volo più breve.',
        'Recording limit reached. Try a flight under two minutes.': 'Limite di registrazione raggiunto. Prova un volo di meno di due minuti.',
        'Open as blocks': 'Apri come blocchi',
        'Open as Python': 'Apri in Python',
        'Recorded path': 'Percorso registrato',
        'Replace your Blockly program with this flight?': 'Sostituire il programma Blockly con questo volo?',
        'Replace your Python script with this flight?': 'Sostituire lo script Python con questo volo?',
        'Route loaded. Python skips movements under 20 cm. Compare with the recorded path.': 'Percorso caricato. Python omette i movimenti sotto i 20 cm. Confronta il volo con il percorso registrato.',
        'Route loaded. Compare your flight with the recorded path.': 'Percorso caricato. Confronta il volo con il percorso registrato.',
        'Flight Academy': 'Accademia di volo',
        'Blockly Lab': 'Laboratorio Blockly',
        'Python Lab': 'Laboratorio Python',
        'Scenario': 'Scenario',
        'Graphics': 'Grafica',
        'Language': 'Lingua',
        'noname': 'senzanome',
        'Toggle expanded view': 'Attiva o disattiva la vista espansa',
        'Run Blockly program': 'Esegui il programma Blockly',
        'Stop and reset Blockly program': 'Ferma e ripristina il programma Blockly',
        'Could not open this Blockly program.': 'Impossibile aprire questo programma Blockly.',
        'Simulated telemetry': 'Telemetria simulata',
        'Loading Flight Field…': 'Caricamento del campo di volo…',
        'Take off': 'Decolla',
        'Land': 'Atterra',
        'Reset': 'Ripristina',
        'View': 'Visuale',
        'Chase': 'Inseguimento',
        'Fixed observer': 'Osservatore fisso',
        'Onboard (FPV)': 'A bordo (FPV)',
        'Keyboard flight controls': 'Comandi di volo da tastiera',
        'Climb / descend': 'Salita / discesa',
        'Yaw': 'Imbardata',
        'Forward / back': 'Avanti / indietro',
        'Strafe': 'Spostamento laterale',
        'On ground': 'A terra',
        'In flight': 'In volo',
        'Taking off': 'Decollo in corso',
        'Landing': 'Atterraggio in corso',
        'Collision': 'Collisione',
        'Could not load the scenario': 'Impossibile caricare lo scenario',
        'Loading scenario…': 'Caricamento dello scenario…',
        '{status}  ·  {altitude} m AGL  ·  {speed} m/s  ·  {heading}°':
            '{status}  ·  {altitude} m dal suolo  ·  {speed} m/s  ·  {heading}°',

        'Controls': 'Comandi',
        'Show touch sticks': 'Mostra joystick touch',
        'Choose a key or an axis to change its assignment. Assignments in use swap. Centre sticks after changes.':
            'Scegli un tasto o un asse per cambiare l’assegnazione. Le assegnazioni già in uso vengono scambiate. Centra i joystick dopo le modifiche.',
        'Keyboard': 'Tastiera',
        'Climb': 'Salita',
        'Descend': 'Discesa',
        'Yaw left': 'Imbardata a sinistra',
        'Yaw right': 'Imbardata a destra',
        'Forward': 'Avanti',
        'Back': 'Indietro',
        'Strafe left': 'Spostamento a sinistra',
        'Strafe right': 'Spostamento a destra',
        'Standard gamepad': 'Gamepad standard',
        'Left stick X': 'Joystick sinistro X',
        'Left stick Y': 'Joystick sinistro Y',
        'Right stick X': 'Joystick destro X',
        'Right stick Y': 'Joystick destro Y',
        '{action} axis': 'Asse — {action}',
        'Reverse {action} axis': 'Inverti asse — {action}',
        'Reverse': 'Inverti',
        'Restore defaults': 'Ripristina impostazioni predefinite',
        'Done': 'Fatto',
        'Yaw / climb': 'Imbardata / quota',
        'Strafe / forward': 'Spostamento laterale / longitudinale',
        'Press a key': 'Premi un tasto',
        '{action} key. {key}': 'Tasto — {action}. {key}',

        'Takeoff & landing': 'Decollo e atterraggio',
        'Take off and land within 25 cm of where you started.': 'Decolla e atterra entro 25 cm dal punto di partenza.',
        'Steady hover': 'Volo stazionario stabile',
        'Hold a steady hover over the launch point for 3 seconds, then land nearby.':
            'Rimani in volo stazionario sopra il punto di decollo per 3 secondi, poi atterra nelle vicinanze.',
        'Orientation': 'Orientamento',
        'Stay near the launch point as you turn to 90° and 180°. Use the Observer camera to watch the nose.':
            'Rimani vicino al punto di decollo mentre ruoti fino a 90° e poi a 180°. Usa la visuale Osservatore fisso per vedere il muso del drone.',
        'Square flight': 'Volo in quadrato',
        'Visit four corners of a 75 cm square at takeoff height, then land at the launch point.':
            'Raggiungi i quattro angoli di un quadrato di 75 cm alla quota di decollo, poi atterra al punto di partenza.',
        'Gate course': 'Percorso a porte',
        'Approach the first orange-and-white gate from the launch side. Fly under each bar in order, then land in a clear area.':
            'Avvicinati alla prima porta arancione e bianca dal lato di decollo. Passa sotto ogni traversa in ordine, poi atterra in un’area libera.',
        'Precision landing': 'Atterraggio di precisione',
        'Find the blue landing pad with the white H and touch down within 20 cm of its center.':
            'Trova la piazzola blu con la H bianca e atterra entro 20 cm dal suo centro.',
        'Flight lesson': 'Lezione di volo',
        'Start lesson': 'Inizia lezione',
        'Retry lesson': 'Ripeti lezione',
        'Open Blockly example': 'Apri esempio Blockly',
        'Show best-run ghost': 'Mostra il drone del volo migliore',
        'The purple aircraft shows your best run during a retry.': 'Il drone viola riproduce il tuo volo migliore durante il nuovo tentativo.',
        'How scoring works': 'Come funziona il punteggio',
        '{distance} ahead': '{distance} in avanti',
        '{distance} back': '{distance} indietro',
        '{distance} right': '{distance} a destra',
        '{distance} left': '{distance} a sinistra',
        '{distance} above': '{distance} più in alto',
        '{distance} below': '{distance} più in basso',
        'Over target': 'Sopra il bersaglio',
        'Collision. Retry and leave more space around the obstacle.': 'Collisione. Riprova lasciando più spazio attorno all’ostacolo.',
        'Lesson complete. Try again to improve your accuracy.': 'Lezione completata. Riprova per migliorare la precisione.',
        'Let takeoff complete before landing.': 'Aspetta la fine del decollo prima di atterrare.',
        'Complete every step before landing and try again.': 'Riprova e completa tutti i passaggi prima di atterrare.',
        'Touch down within {distance} of the target on your next attempt.': 'Nel prossimo tentativo atterra entro {distance} dal bersaglio.',
        'Climbing to hover height.': 'Salita alla quota di volo stazionario.',
        'Use Take off to begin, then fly the lesson.': 'Per iniziare, premi Decolla e segui le indicazioni della lezione.',
        'Release the controls near the launch point and let the drone settle.': 'Rilascia i comandi vicino al punto di decollo e lascia stabilizzare il drone.',
        'Turn to {heading}° and hold for half a second.': 'Ruota fino a {heading}° e mantieni l’orientamento per mezzo secondo.',
        'Fly to corner {current} of {total} at takeoff height.': 'Raggiungi l’angolo {current} di {total} alla quota di decollo.',
        'Pass under gate {current} of {total} from the launch side.': 'Passa sotto la porta {current} di {total} dal lato di decollo.',
        'Center over the H, let horizontal motion settle, then land.': 'Centrati sopra la H, attendi che il drone smetta di spostarsi in orizzontale e atterra.',
        'All gates cleared. Find an open patch and land.': 'Hai superato tutte le porte. Trova un’area libera e atterra.',
        'Return to the launch point, settle into a hover and land.': 'Torna al punto di decollo, stabilizza il drone in volo stazionario e atterra.',
        '{time} s elapsed': '{time} s trascorsi',
        '{time}/3 s steady': '{time}/3 s in volo stazionario',
        '{current}/{total} gates': '{current}/{total} porte',
        '{current}/{total} steps': '{current}/{total} passaggi',
        '{distance} landing error': '{distance} di errore all’atterraggio',
        '{count} collisions': '{count} collisioni',
        '{count} collision': '{count} collisione',
        'Score {score}/100': 'Punteggio {score}/100',
        'Preparing the flight field.': 'Preparazione del campo di volo.',
        'Start the lesson to track your flight and earn a score.': 'Inizia la lezione per registrare il volo e ottenere un punteggio.',
        'Personal best {score}/100 · {time} s': 'Record personale {score}/100 · {time} s',
        'Fly through all five gates in order and land. Passing through their centers earns 100. The score drops with average sideways error.':
            'Attraversa tutte e cinque le porte in ordine e atterra. Passare per il centro di ciascuna porta vale 100 punti. Il punteggio diminuisce in base allo scarto laterale medio.',
        'Finish every step and land within {distance} of the target. Centered landings earn 100. The score drops as the landing error grows.':
            'Completa tutti i passaggi e atterra entro {distance} dal bersaglio. Un atterraggio al centro vale 100 punti. Il punteggio diminuisce all’aumentare dello scarto.',
        'Collisions end the attempt. Time breaks ties between equally accurate flights.':
            'Una collisione termina il tentativo. A parità di precisione, vince il volo più rapido.',
        'The Flight Field could not be prepared. Try starting the lesson again.':
            'Impossibile preparare il campo di volo. Riprova ad avviare la lezione.',
        'Replace the current Blockly program with this example?': 'Sostituire il programma Blockly corrente con questo esempio?',
        'The example could not be opened.': 'Impossibile aprire l’esempio.',

        'Run a Python flight script in the simulator. Move in centimetres and turn in degrees.':
            'Esegui uno script di volo Python nel simulatore. Gli spostamenti sono in centimetri e le rotazioni in gradi.',
        'Example': 'Esempio',
        'Fly a square': 'Vola in quadrato',
        'Detect a marker': 'Rileva un marcatore',
        'Follow a line': 'Segui una linea',
        'Land on a marker': 'Atterra su un marcatore',
        'Load': 'Carica',
        'Flight script': 'Script di volo',
        'Run script': 'Esegui script',
        'Stop and reset': 'Ferma e ripristina',
        'Script output': 'Output dello script',
        'Last simulated camera frame': 'Ultimo fotogramma della camera simulata',
        'Supported commands': 'Comandi supportati',
        'Use': 'Usa',
        'and': 'e',
        'Move with': 'Spostati con',
        'or the corresponding back, left, right, up and down commands. Turn with':
            'o con i comandi corrispondenti per andare indietro, a sinistra, a destra, in alto e in basso. Ruota con',
        'or': 'o',
        'to inspect': 'per leggere',
        'These readings are simulated.': 'Queste letture sono simulate.',
        'with values from −100 to 100. Each call applies the input for 0.25 seconds.':
            'con valori da −100 a 100. Ogni chiamata applica il comando per 0,25 secondi.',
        'to read 160 × 120 simulated pixels. The vision examples use the yellow line and magenta landing marker in Flight Field.':
            'per leggere un’immagine simulata di 160 × 120 pixel. Gli esempi di visione usano la linea gialla e il marcatore di atterraggio magenta nel campo di volo.',
        'Height (cm):': 'Altezza (cm):',
        'Frame': 'Fotogramma',
        'Marker detected': 'Marcatore rilevato',
        'Coverage percent': 'Copertura percentuale',
        'Marker outside the frame': 'Marcatore fuori dall’inquadratura',
        'End marker detected': 'Marcatore finale rilevato',
        'Line outside the frame': 'Linea fuori dall’inquadratura',
        'Marker centered. Landing.': 'Marcatore centrato. Atterraggio.',
        'Marker not centered. Landing here.': 'Marcatore fuori centro. Atterraggio qui.',
        'Example loaded.': 'Esempio caricato.',
        'Example loaded. Select Flight Field for the vision course.':
            'Esempio caricato. Seleziona il campo di volo per il percorso di visione.',
        'The example could not be loaded.': 'Impossibile caricare l’esempio.',
        'Forward camera': 'Camera anteriore',
        'Downward camera': 'Camera rivolta verso il basso',
        'Running…': 'Esecuzione in corso…',
        'Script complete.': 'Script completato.',
        'Script stopped. Aircraft reset.': 'Script fermato. Drone ripristinato.',
        'Script stopped.': 'Script fermato.',
        'Script interrupted because the window lost focus. Aircraft reset.':
            'Script interrotto perché la finestra ha perso il focus. Drone ripristinato.',
        'Aircraft reset.': 'Drone ripristinato.',
        'Collision. Automatic simulated landing.': 'Collisione. Atterraggio automatico simulato.',

        'Open Python Lab and wait for the scenario': 'Apri il laboratorio Python e attendi il caricamento dello scenario',
        'A Python program is already running': 'È già in esecuzione un programma Python',
        'The flight was interrupted': 'Il volo è stato interrotto',
        'A flight command is already running': 'È già in esecuzione un comando di volo',
        'Flight arguments must be finite numbers': 'Gli argomenti dei comandi di volo devono essere numeri finiti',
        'Take off before moving the drone': 'Decolla prima di spostare il drone',
        'A simulated move must be within 10 metres': 'Uno spostamento simulato può essere al massimo di 10 metri',
        'Unsupported flight command: {command}': 'Comando di volo non supportato: {command}',
        'Wait for the current flight command': 'Attendi il completamento del comando di volo corrente',
        'Unsupported simulator command': 'Comando del simulatore non supportato',
        'The simulated camera is loading': 'La camera simulata è in fase di caricamento',
        'Choose the down or forward camera': 'Scegli la camera “down” o “forward”',
        'print() accepts up to 8 text, number or truth values': 'print() accetta fino a 8 valori di testo, numerici o booleani',
        'Choose the "down" or "forward" camera': 'Scegli la camera "down" o "forward"',
        'Unsupported Tello method': 'Metodo Tello non supportato',
        '{method}() needs {count} arguments': '{method}() richiede {count} argomenti',
        '{method}() argument {index} needs an integer between {min} and {max}':
            'l’argomento {index} di {method}() deve essere un intero tra {min} e {max}',
        'Invalid camera frame received from the simulator': 'Il simulatore ha restituito un fotogramma non valido',
        'Choose "magenta" or "yellow"': 'Scegli "magenta" o "yellow"',
        'Pixel coordinates must be integers inside the camera frame': 'Le coordinate dei pixel devono essere interi all’interno del fotogramma',
        'Indent with spaces': 'Usa gli spazi per il rientro',
        'Unsupported syntax': 'Sintassi non supportata',
        'Expected "{token}"': 'Atteso "{token}"',
        'Expected a variable name': 'Atteso un nome di variabile',
        'At most 8 arguments are supported': 'Sono supportati al massimo 8 argomenti',
        'Unsupported Tello method "{method}"': 'Metodo Tello "{method}" non supportato',
        'Unsupported readable field "{field}"': 'Campo leggibile "{field}" non supportato',
        'Expression nesting limit reached': 'Limite di annidamento delle espressioni raggiunto',
        'Only telemetry and camera calls return a value': 'Solo le chiamate di telemetria e della camera restituiscono un valore',
        'range() needs 1 to 3 arguments': 'range() richiede da 1 a 3 argomenti',
        'Unexpected token "{token}"': 'Elemento sintattico imprevisto "{token}"',
        'Use a script of at most {count} characters': 'Usa uno script di al massimo {count} caratteri',
        'Enter a flight script': 'Inserisci uno script di volo',
        'Statement nesting limit reached': 'Limite di annidamento delle istruzioni raggiunto',
        'Indent the statements inside the block': 'Fai rientrare le istruzioni all’interno del blocco',
        'Unexpected indentation': 'Rientro imprevisto',
        'Use break inside a loop': 'Usa break all’interno di un ciclo',
        'Expected a finite number': 'Atteso un numero finito',
        'Create a Tello() and assign it to {variable}': 'Crea un Tello() e assegnalo a {variable}',
        'Call connect() first': 'Chiama prima connect()',
        'script command limit reached': 'raggiunto il limite di comandi dello script',
        'script camera capture limit reached': 'raggiunto il limite di fotogrammi dello script',
        'script image operation limit reached': 'raggiunto il limite di operazioni sulle immagini dello script',
        '{name}() needs a camera frame as its first argument': '{name}() richiede un fotogramma come primo argomento',
        'Unknown value "{name}"': 'Valore "{name}" sconosciuto',
        'The value has no readable field "{field}"': 'Il valore non ha un campo leggibile "{field}"',
        'Compare text, numbers or truth values': 'Confronta testi, numeri o valori booleani',
        'Compare values of the same type': 'Confronta valori dello stesso tipo',
        'Unsupported expression': 'Espressione non supportata',
        'script step limit reached': 'raggiunto il limite di passi dello script',
        'Import Tello with "from djitellopy import Tello" first': 'Importa prima Tello con "from djitellopy import Tello"',
        'range() needs integer arguments': 'range() richiede argomenti interi',
        'range() step cannot be zero': 'Il passo di range() non può essere zero',
        'loop limit is {count} iterations': 'il limite del ciclo è di {count} iterazioni',
        'Unable to start the Python Lab worker': 'Impossibile avviare il processo del laboratorio Python',
    };

    const placeholder = /\{(\w+)\}/g;
    const interpolate = (message, values) => message.replace(placeholder, (token, key) =>
        Object.hasOwn(values, key) ? values[key] : token);
    // Keep diagnostics and the worker protocol in one language. Translate their
    // templates at the UI boundary while preserving line numbers and Python names.
    const errorPatterns = Object.keys(italian).filter(message => message.includes('{')).map(template => {
        let source = '';
        let start = 0;
        const keys = [];
        const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        for (const match of template.matchAll(placeholder)) {
            source += escape(template.slice(start, match.index)) + '(.+?)';
            keys.push(match[1]);
            start = match.index + match[0].length;
        }
        return { template, keys, pattern: new RegExp('^' + source + escape(template.slice(start)) + '$') };
    });

    function createLocale(preference) {
        const language = preference === 'it' ? 'it' : 'en';
        const t = (message, values = {}) => interpolate(
            language === 'it' && Object.hasOwn(italian, message) ? italian[message] : message, values);
        const decimals = new Map();
        function number(value, digits) {
            if (!decimals.has(digits)) decimals.set(digits, new Intl.NumberFormat(language, {
                minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false,
            }));
            return decimals.get(digits).format(value);
        }
        function error({ message }) {
            if (language === 'en') return message;
            const line = /^Line (\d+): (.*)$/s.exec(message);
            if (line) return 'Riga ' + line[1] + ': ' + error({ message: line[2] });
            if (Object.hasOwn(italian, message)) return italian[message];
            for (const { template, keys, pattern } of errorPatterns) {
                const match = pattern.exec(message);
                if (match) return t(template, Object.fromEntries(keys.map((key, index) => [key, match[index + 1]])));
            }
            return message;
        }
        function apply(document) {
            document.documentElement.lang = language;
            for (const node of document.querySelectorAll('[data-i18n]')) {
                node.textContent = t(node.textContent.trim());
            }
            for (const node of document.querySelectorAll('[data-i18n-label]')) {
                node.setAttribute('aria-label', t(node.getAttribute('aria-label')));
            }
        }
        return { language, t, number, error, apply };
    }

    if (typeof module === 'object' && module.exports) module.exports = { createLocale };
    if (typeof window === 'object') {
        window.DroneLocale = createLocale(window.localStorage.getItem('selectedLanguage'));
    }
})();
