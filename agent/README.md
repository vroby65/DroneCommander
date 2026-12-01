# DroneCommander maintenance

Static browser app for programming simulated drone flights with Blockly and Three.js.
No build step or package installation is required. Serve the repository with
`python3 -m http.server 8000`; open `http://127.0.0.1:8000/`.

- `index.html` loads the bundled libraries and app scripts in dependency order.
  `js/manual-flight.js` supplies pure training motion. `js/flight-controls.js`
  arbitrates Free Flight, Flight Academy, Blockly Lab and Python Lab.
- `js/control-settings.js` manages local input preferences and touch events.
  `css/control-settings.css` styles the remapping panel and Mode 2 sticks.
- `js/flight-academy.js` owns lesson scoring. `js/python-lab.js` runs in a
  Worker and dispatches validated simulator commands through `js/lab-ui.js`.
- `js/academy-ghost.js` records bounded best-flight tracks and renders the
  independent comparison aircraft during retries.
- `js/recording-ui.js` samples Free Flight using the Academy track format.
  `js/flight-recording.js` simplifies the airborne path and generates editable Blockly XML and Python.
- `js/dock-guide.js` presents the optional dock tutorial, tracks normal touchdowns, and projects
  the in-flight waypoint. The existing mode selector and `js/lab-ui.js` own lab selection and
  starter loading. The browser suite runs the facilitator routes in `examples/island-dock.xml`
  and `examples/island-dock.py` against both marked deck and crate geometry.
- `js/scenario-activities.js` uses the same guide card for Free Flight gate crossings,
  sculpture inspection and Mystery Photo. Photos come from the onboard camera
  and stay in memory. Handover, reset, timer, role swap and recorder integration
  are exercised in the Chrome suite.
- `js/flight-art.js` provides training-mode visuals, and `css/lab.css`
  styles the shared controls and mode-specific layout.
- `js/simulated-camera.js` renders bounded camera frames for Python Lab.
  Verify the three vision examples in Flight Field after changing the camera,
  worker, or vision-course geometry.
- `js/app.js` initializes localization, Blockly, Three.js, and the scenario list.
- `js/drone-commands.js` owns rendering, flight, collision handling and media.
- `js/ui.js` owns UI events, localization and scenario selection.
- `backgrounds/list.json` lists the four scenarios and their English names. Each scenario JSON
  references local terrain textures and OBJ/MTL models. Rotations are degrees;
  coordinates are Y-up; scales are uniform. Keep the take-off origin clear.
  Terrain stays flat within 500 units of the origin to support the extended scenery.
  A scenario may tint the terrain with a `groundTint` hex colour.
- Scenario meshes automatically receive shadows and collision registration.
  The default collision uses the surface height. OBJ objects named
  `flight-obstacle` represent individual axis-aligned solids, such as posts and
  roofs, and are checked along each flight segment. Keep each object's bounds
  tight to the solid it represents so that openings stay clear.
- `libs/` contains the bundled Three.js r124 and Blockly libraries; no CDN needed.
- `tools/build-scenery.py` generates the four `models/details-*.obj` assets and
  `models/scenery.mtl`. Edit the generator and run `python3 tools/build-scenery.py`
  rather than hand-editing generated vertices. No external Python dependencies.

Run `node --test tests/*.test.cjs` for the simulator, Academy and Python tests. Scenery tests use the
bundled Three.js loaders to check assets, materials, geometry size, clearance
at takeoff, and flight through the training course. Run
`node --test tests/browser-regressions.cjs` for browser regressions. Set `CHROME_PATH`
if Chromium is installed outside the default location, and set `DRONECOMMANDER_URL`
to run the same checks on a deployment. For manual verification,
load `examples/campo-di-volo.xml` in Flight Field, switch through all four scenarios,
inspect props and shadows, take off and land, and check the on-board camera.
Check the browser console for missing assets. Check all three graphics profiles
when changing rendering. Inspect the final diff and keep changes scoped.

Update this guide when entrypoints, scenario format, generation, or verification
commands change. Keep feature descriptions synchronized in `README.md`.
