# DroneCommander milestone validation

The starting point was commit `0888b7ffabe05ab9615831dc4b449e944bb5258b`. GitHub identifies [zey-2/DroneCommander](https://api.github.com/repos/zey-2/DroneCommander) as a public fork of [vroby65/DroneCommander](https://github.com/vroby65/DroneCommander), with `main` as the default branch.

## V0.1 · Baseline

- All five original scenery tests passed on Node 26.13.1.
- Chrome 158 loaded the unchanged app over local HTTP in about 5.3 seconds, including the initial model and scenario list. It started in English with a blank scenario selection. English help returned HTTP 200.
- All four scenarios loaded. The 49-block training XML survived export, import, and reload. The training program flew through the course and landed at world X −155, Z −47. Stop returned it to the origin. The onboard render target was active. Chrome reported zero app or asset errors in this run.
- The [original screen](../screenshots/baseline-flight-field.png) shows the Blockly editor, the initial camera angle, and the strong green terrain.
- [Upstream Pages](https://vroby65.github.io/DroneCommander/) returned HTTP 200. At baseline, Pages was disabled for the fork and its Pages URL returned HTTP 404.

The working copy adds an English quick start, English scenario display names, and defaults new visits to Free Flight in Flight Field. The scenario files and Italian labels use their original identifiers.

The updated app loaded all four scenarios under a local `/DroneCommander/` path, matching the URL shape of GitHub Pages project hosting. Both the original and updated apps produced a non-empty PNG and VP9 WebM from Blockly with the preview hidden. English help and Italian-to-English scenario switching worked under that project path.

## V0.2 · Visual experience

The Flight Field uses original low-poly trees and benches from the scenery generator, lead-in pavement markings, a muted terrain tint, hemisphere lighting, and a directional key light. The training aircraft has a white shell, aqua nose and front motors, amber rear motors, and rotor discs during flight. Camera views are chase, fixed observer, and onboard. Blockly retains its orbit view, onboard preview, and legacy aircraft. Chrome checked the three graphics profiles and a narrower viewport. [Updated Flight Field](../screenshots/flight-field-balanced.png)

| Run | Observed result |
|---|---|
| Original Flight Field, Balanced, 1440 × 900, with onboard preview | 0.7 animation frames/s in software-rendered Chrome |
| Updated Flight Field, Performance, 1024 × 720, Free Flight | 33.8 animation frames/s in software-rendered Chrome |
| Updated Flight Field, 1024 × 720, Free Flight, hardware accelerated | Performance 60 FPS, Balanced 60 FPS, Quality 55.4 FPS |

All runs used headless Chrome 158 on Windows with a Snapdragon X X126100 and 16 GiB RAM. The software runs used ANGLE SwiftShader. Viewport size, graphics profile, and camera count differ between the original and updated samples. The hardware run used ANGLE Direct3D11 on an Adreno X1-45. It sampled the stationary field for 1.5 seconds per profile and measured a 17 ms 95th-percentile frame interval in each profile. The results meet the provisional performance targets in these short samples. Extended flight profiling and feedback from the intended learners remain open.

## V0.3 · Free Flight

Chrome verified takeoff, keyboard translation and yaw, braking to hover, all three views, resize, landing, and reset on mode change. A browser test supplied standard gamepad axes and verified movement and release on disconnect. The physical controller check remains open. A simulated blur cleared held input. Switching to Blockly, stopping mid-flight, then immediately rerunning the original XML landed on the original pad.

Training positions, speeds, and heading use a documented metres-based profile. The scene scale is approximately 40 scene units per metre. The 0.32 m takeoff increment and motion parameters are simulation choices awaiting real-aircraft calibration. Saved Blockly programs keep their original scene units.

- [ ] **Calibrate the training profile against a physical Tello.** Awaiting access to a drone. When one is available, measure takeoff height, hover drift, movement and braking, and yaw response. Compare the measurements with the simulator and record any tuning changes.

## V0.4 · Flight Academy

Six lessons cover takeoff and landing, steady hover, orientation, square flight, ordered gates, and precision landing. Tests confirm the hover tolerance and duration, heading wrap, corner order, gate direction and clearance, landing error, collision rejection, and personal-best ordering. Local records favour accuracy first and use elapsed time to break ties.

Chrome completed the first lesson with 0 cm landing error, zero collisions, and a 100/100 score. The record persisted across reload. The guided Blockly square opened from the Academy and landed back on the launch pad. [Flight Academy](../screenshots/flight-academy.png)

## V0.5 · Python Lab

The bounded Python worker runs a small flight-oriented grammar and a simulated Tello command set. Tests exercise route execution, telemetry, work limits, rejected imports and browser operations, command sequencing, and cancellation over worker transport. The [Python Lab guide](python-lab.md) records the supported grammar and the Pyodide evaluation.

Chrome ran the example square and returned to the launch pad. The script printed 36 cm simulated height. **Stop and reset** returned the aircraft to launch during a second run. An unsupported import produced a line error. [Python Lab](../screenshots/python-lab.png)

## Follow-on · Python camera and vision

Node tests cover frame orientation, pixel coordinates, synthetic color detection, typed frame transfer, and bounded image operations. Chrome ran all three vision examples, sampled RGBA from the forward view, and reran the square both locally and on GitHub Pages. The vision landing finished 2.1 cm from the marker center locally and 1.1 cm away on Pages.

## Follow-on · Touch controls and input mappings

Local and GitHub Pages Chrome runs verified keyboard and gamepad remapping, saved preferences after reload, defaults restoration, and neutral input after gamepad disconnect. Mobile Chrome emulation verified movement with the on-screen sticks, touch cancellation, and hiding the sticks. Physical touchscreen and gamepad checks remain open.

## Follow-on · Academy best-run ghost

The Academy stores a bounded flight track with a new personal best. The comparison aircraft is opt-in for a retry. It follows the recorded position and heading independently of the learner’s aircraft and collision checks. Earlier scores without a track remain readable.

Node tests cover bounded recording, interpolation, older records, opt-in playback, and cleanup across modes. Chrome verified that a scored track persisted across reload and that the ghost moved independently during the next attempt. Toggling the ghost off or leaving the Academy cleared it from view.

## Attribution and asset provenance

- The project [MIT notice](../LICENSE) retains the original copyright.
- The [generated scenery](../models/readme.md) is documented under the project licence. The new training aircraft is procedural.
- The bundled Three.js and Blockly licences are included with their versions in the [library notes](../libs/readme.md).
- Several legacy OBJ/STL models, raster textures, icons, and the drone MP3 lack individual source and licence records in the checkout. The legacy tree material references a TurboSquid sample path. Confirm the intended use of these existing assets before broader publication.
