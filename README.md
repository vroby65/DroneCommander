# DroneCommander

![DroneCommander Free Flight in Flight Field](screenshots/flight-field-balanced.png)

DroneCommander is a browser-based 3D drone playground. Practise flying, try short lessons, or program the same simulator with Blockly and a flight-oriented subset of Python.

## Online Demo

[Open DroneCommander](https://zey-2.github.io/DroneCommander/).

[Open the original upstream simulator](https://vroby65.github.io/DroneCommander/).

## Quick Start

1. Open the local app and choose **Free Flight**. **Flight Field** opens by default.
2. Click **Take off**. Use **W/S** to climb or descend, **A/D** to yaw, and the **arrow keys** to move relative to the aircraft. Release the controls to brake toward hover.
3. Try **Fixed observer** to practise steering as the drone turns toward you, and **Onboard (FPV)** to see from the nose. Click **Land** or **Reset** to start another flight.
4. Choose **Flight Academy** to practise hovering, orientation, square flight, gates, and precision landing. Start with **Takeoff & landing**. After saving a personal-best flight with a recorded track, turn on **Show best-run ghost** to compare your next attempt.
5. Use **Open Blockly example** in a lesson to program the flight. Save your current workspace first if you want to keep it. Try the [Python Lab square](docs/python-lab.md) to see the same idea in code.

Free Flight and Flight Academy use Mode 2 by default for standard gamepads and touch sticks. Use **Controls** to change keyboard bindings, swap or reverse gamepad axes, and show or hide the touch sticks. The browser remembers these settings. The on-screen buttons handle takeoff, landing, and reset. Centre the gamepad after a reset or loss of focus to resume movement.

On a phone, use the two on-screen sticks together to steer. Rotating the screen releases the sticks while the drone stays airborne. Touch a stick again to resume steering.

Training telemetry is simulated. The training modes use metres, seconds, and clockwise heading, with 0° pointing along world −X and 90° along world −Z. The world is Y-up and uses approximately 40 scene units per metre for the training profile. The Python Lab uses centimetres for Tello-style movement commands. Blockly XML retains the original scene units. See the [milestone validation](docs/validation.md) for browser checks, device measurements, and asset provenance.

## Features

- **Free Flight** with keyboard and standard gamepad control, acceleration, braking toward hover, and chase, observer, and onboard views.
- **Flight Academy** with six lessons, collision and accuracy feedback, quick retries, local personal bests, and an optional best-run ghost.
- **Python Lab** with an isolated worker, bounded flight scripts, simulated telemetry, and synthetic camera frames. The vision examples detect a marker, follow a line, and guide a landing.
- **Visual programming** with Blockly blocks for logic, loops, math, variables, functions, flow, sensors, and drone commands.
- **3D simulation** powered by Three.js, with terrain-aware takeoff and landing behavior.
- **Collision emergency handling** that stops the Blockly program and rapidly lands the drone at its last safe position.
- **Return to base** that climbs over obstacles when the direct route is blocked and descends to the usual hover height above the launch point.
- **Drone commands** for take off, land, photos, video recording, set/change altitude, set/change angle, walk, walk climbing, slide, absolute/relative 3D movement, smooth curved flight, return to base, wait, smoke trail, and speed control.
- **Smooth curve handling** with coordinate-based curved flight that leaves the drone direction unchanged.
- **Sensor blocks** for keyboard input, X/Z position, altitude, direction, and speed.
- **Scenarios**: flight field with a marked runway, training gates at different heights, a low tunnel, a pylon slalom and a precision landing pad; urban track with crossings, streetlights, a bus shelter, fountain and striped kiosk; metropolis with a landscaped plaza, pergola, kiosk and public sculpture; tropical island with a timber dock, lighthouse, navigation buoys and a moored sailing dinghy.
- **Extended scenery areas**: longer runways and boulevards, outer gardens and rest areas, and an extended dock and buoy route. The central 500-unit terrain radius stays flat to support scenery.
- **Graphics profiles**: Performance, Balanced, and Quality.
- **On-board drone camera** with a live picture-in-picture view from the nose of the drone. The camera follows yaw, pitch, and roll and supports timestamped PNG photo and video downloads.
- **Light and dark themes** for the full interface and Blockly workspace, with the selected theme remembered in browser local storage.
- **Scratch-style block zoom** with controls to enlarge, reduce, or reset the Blockly workspace, plus mouse-wheel and pinch zoom.
- **Program management** with New, Save, Load, autosave to browser local storage, and remembered file names.
- **Ryze/DJI Tello execution** through the companion [Drone Commander Tello Driver](https://github.com/vroby65/DroneCommander-Driver).
- **English and Italian** interface and help.
- **Resizable layout** with a Blockly editor, 3D viewer, and status panel with live program-variable values.

## Screenshots

### Take Off And Land

![Take off and land program](screenshots/takeoff-land.png)

### Speed And Smoke Trail

![Speed and smoke trail program](screenshots/smoke-flight.png)

## Run Locally

Serve this checkout with any static HTTP server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [DroneCommander on localhost](http://127.0.0.1:8000/). The app loads scenarios, textures, models, sounds, and help from the server.

## Turn a Free Flight into a program

### Island dock coding lesson

In **Free Flight**, select **Land on the island dock** in the Flight Field activity menu, then **Start lesson**. The guide takes you to Tropical Island, shows a dock marker in flight, and prompts you to land over the four white corners. A successful landing offers **Open Blockly Lab**. Load the starter, write the movements between takeoff and landing, and run your prediction. Repeat the challenge in Python. Use **Hint** for help or close the guide to explore freely. **Activity guide** beside Help restores it.

For facilitators, the [worked Blockly route](examples/island-dock.xml) and [worked Python route](examples/island-dock.py) land between the white corners. Load the XML using Blockly’s **Load** button or paste the Python example into Python Lab. For the crate beside the markings, change the last Blockly walk from 84 to 98 scene units, or change Python’s `forward_cm` from 210 to 245. Ask the children what they expect before running the edit.

### Record your own route

Flight Field invites you to record a pass through any orange-and-white gate. In Metropolis, record a flight to the western plaza and photograph the sculpture and pergola together. After landing, choose **Open as blocks**. Try changing one movement and predicting the next pass or camera angle.

**Mystery Photo** is a two-player game in Urban Course, Metropolis and Tropical Island. The first pilot frames a detail, takes a clue photo and hands over the controls. The finder starts at the launch pad, can pin the clue while flying, and takes a comparison photo. The clue maker confirms the match. Swap roles to play again. From round two, the finder can turn on **Time this search**. To code the search route, choose **Record the finder’s route for coding** at handover, fly, then land and open the recording in a lab. The pictures stay in memory for the round.

In **Free Flight**, open **Flight recorder** and choose **Record from launch pad**. Take off, fly a short route and land. Try flying straight, turning, then flying straight again. The recorder saves your last completed route on this browser. Open the recorder in the same scenario to use it again.

Choose **Open as blocks** or **Open as Python**, then run the program in that lab. The purple **Recorded path** shows where you originally flew. Change one distance or angle, predict where the drone will land, and run it again. Blockly supports XML file saving, and Python Lab remembers edits in the browser.

The program recreates the route as movements and turns. Timing, pauses and banking are omitted, and simultaneous motions may take a different path. Python movement commands use whole centimetres and skip components under 20 cm. Short flights with distinct legs give the clearest programs. A reset, collision, or scenario change cancels an unfinished recording.

## Blockly Lab

1. Drag a **Start** block into the Blockly workspace.
2. Attach drone blocks such as **take off**, **set altitude**, **walk**, **walk climbing**, **go to**, **move by**, **curve abs**, **curve**, **take a photo**, **start recording**, **save recording**, **return to base**, **change angle**, and **land**.
3. Click the green play button to run the program in the 3D viewer. When the program finishes, the drone remains at its final position; click play again to reset and rerun it, or click stop to reset it without starting a new run.
4. Use the panel directly below the 3D viewer to inspect or adjust X, Z, altitude, direction, and flight status. During execution it also lists every Blockly variable and its current value, one per line.
5. Enable **Camera preview** in the 3D viewer toolbar to show the on-board view in the top-left corner of the main scene. The preview remains available when the viewer is fullscreen.
6. Add a **take a photo** block to download a timestamped PNG from the on-board camera at that point in the program. This works even when the preview is hidden.
7. Place **start recording** before the actions to film, then use **save recording** to stop the camera and download the timestamped video. Recording also works with the preview hidden; stopping the program before saving cancels the active recording.
8. Select **Dark theme** at the top-right of the Blockly panel to switch the entire interface between light and dark modes.
9. Use the Blockly zoom controls to enlarge, reduce, or reset the block size. You can also zoom with the mouse wheel or a pinch gesture.
10. Use **Save** and **Load** to export or import Blockly XML programs.
11. Switch scenario or graphics profile from the toolbar. Both selections are restored when you reload the page.

To fly the complete training course, select **Flight Field** and open [the training program](examples/campo-di-volo.xml) with **Load**. It passes through the gates and tunnel, weaves around the pylons, and lands on the marked pad.

## Tutorials

The project tutorials cover getting started, flying around the metropolis, using XYZ coordinates, and programming curved flights. [Browse the Italian PDF tutorials](tutorial/).

## On-board Camera

The secondary camera renders the same Three.js environment from a mounting point just beyond the drone nose. Because its position and orientation are calculated in the drone's local coordinate space, the image follows turns, climbs, dives, and banking maneuvers.

The preview is overlaid in the top-left corner of the main 3D canvas and occupies one eighth of its area, so it does not affect panel sizing or the surrounding layout. It can be shown or hidden with the **Camera preview** checkbox in the viewer toolbar, and the selected visibility is remembered in browser local storage. The preview remains visible in fullscreen mode. Its dedicated render target supplies full camera frames to the **take a photo**, **start recording**, and **save recording** blocks.

Video recording targets 30 fps at a 4:3 resolution up to 960×720. Drone Commander selects WebM (VP9 or VP8) or MP4 according to browser support. The **save recording** block terminates the recording and downloads the resulting timestamped file.

The telemetry panel includes a **Photo/video folder** setting. In browsers that support writable directory selection, choose a folder once and photos and completed recordings are saved directly into it. The selected directory handle is remembered; the browser may ask for permission again after a restart. For privacy the browser exposes only the folder name, not its absolute path. Unsupported browsers, missing permissions, and write errors safely fall back to the browser's normal download behavior.

Firefox does not currently support the [`showDirectoryPicker()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker) API required by this setting, so Drone Commander hides the folder selector and uses normal downloads there. Firefox users can choose a global download folder, or ask where to save each file, under **Settings → General → Files and Applications → Downloads**. This browser setting applies to all downloads, not only to Drone Commander.

## Collision Emergency Handling

Every commanded flight position is checked against the terrain and scenery objects. If a trajectory would place the drone inside either one, Drone Commander immediately cancels the active command and command queue, stops the Blockly program, and discards any active camera recording.

The drone returns to its last collision-free position and performs a 300 ms emergency landing onto the surface below it. Pitch and roll are leveled, the propellers and engine sound stop at touchdown, and the **Run** button becomes available again. Normal takeoff and landing use terrain-aware safe altitudes and do not trigger the collision emergency.

## Fly On A Real Tello

The companion [Drone Commander Tello Driver](https://github.com/vroby65/DroneCommander-Driver) is a native Go/Fyne application that loads the XML programs saved by Drone Commander and executes them on a Ryze/DJI Tello through Tello SDK 2.0.

Create and test the program in this simulator, save it as an XML file, then open it in the driver. Test it again in the driver's offline simulation mode before connecting to the drone's `TELLO-...` Wi-Fi network. For indoor flight, the driver interprets one Drone Commander unit as one centimeter and enforces the Tello movement limits documented in its README.

## Relative Movement Coordinates

The **move by** block interprets X/Y/Z relative to the drone's current direction. X moves right/left, Y moves up/down, and Z moves forward/backward. Changing the drone angle rotates the X/Z movement axes while leaving Y vertical.

## Curved Flight Notes

The **curve** and **curve abs** blocks fly through the current position, an intermediate point, and a destination point. Curves are interpolated as smooth arcs where possible and do not change the drone direction. The arc is calculated in the 3D plane defined by the three points, so circular paths can be horizontal, vertical, or tilted.

The drone banks while moving along a curve, so consecutive curve commands transition without separate pauses for tilting and straightening the drone.

For **curve abs**, both the intermediate point and destination use absolute program coordinates. For relative **curve** blocks, X/Y/Z is an offset from the current position, while XD/YD/ZD is an offset from that intermediate point. Both offsets rotate with the drone's current direction: Z is forward/backward and X is right/left.

## Project Structure

- `index.html` - Application shell, layout, and ordered script loading.
- `js/blockly.js` - Custom Blockly blocks, JavaScript generators, light/dark Blockly themes, toolbox setup, and workspace persistence.
- `js/drone-commands.js` - Three.js simulation, main and on-board cameras, command queue, flight commands, scenarios, collision handling, audio, and rendering.
- `js/ui.js` - Camera controls, theme switching, status inputs, live program-variable monitoring, program actions, layout, localization, and selectors.
- `js/app.js` - Startup sequence that initializes localization, Blockly, Three.js, and the render loop.
- `js/manual-flight.js` and `js/flight-controls.js` - Time-based training motion, input adapters, mode ownership, and simulator commands.
- `js/flight-academy.js`, `js/python-lab.js`, and `js/lab-ui.js` - Lessons, bounded Python execution, and lab controls.
- `js/flight-art.js` and `css/lab.css` - Training aircraft, waypoint visuals, and mode layout.
- `js/simulated-camera.js` - On-demand camera frames and the Python vision course.
- `doc/` - Help pages in supported languages.
- `backgrounds/` - Scenario definitions.
- `models/` - Drone and scene models.
- `textures/` - Terrain, sky, and object textures.
- `sounds/` - Drone audio assets.
- `libs/` - Vendored Blockly and Three.js libraries.
- `screenshots/` - README screenshots generated from the current app.

## Acknowledgments

Thanks to Luigi Torelli for his contributions to the development of Drone Commander.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

## Contributing

Contributions are welcome. Open an issue or pull request to suggest fixes, new blocks, new scenarios, translations, or documentation improvements.
