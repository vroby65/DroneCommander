# Python Lab

Choose **Python Lab**, run a square with the example below, and watch the route in the 3D view. **Stop** cancels the script and the flight.

```python
from djitellopy import Tello

drone = Tello()
drone.connect()
drone.takeoff()
distance_cm = 100
for side in range(4):
    drone.move_forward(distance_cm)
    drone.rotate_clockwise(90)
print("Height (cm):", drone.get_height())
drone.land()
drone.end()
```

## Supported syntax

- Write one statement per line. Indent loops with spaces. A comment starts with `#`.
- Use `from djitellopy import Tello`, assign `Tello()` to a variable, and call methods on that variable.
- Store numbers and quoted text in variables. Number expressions support `+`, `-`, `*`, `/`, and parentheses. Use integer calculations for command arguments. Division produces a Python float, so use multiplication or addition for distance expressions intended to transfer to DJITelloPy.
- Repeat statements with `for name in range(stop)`, `range(start, stop)`, or `range(start, stop, step)`. Each loop allows up to 32 iterations. The editor runs up to 256 statement steps and 256 dispatched calls per script.
- Use `if`, `else`, comparisons, `and`, `or`, `not` and `break` for bounded flight decisions. Use `abs(value)` and `round(value)` for numeric corrections.
- Display up to eight text or number values at a time with `print(...)`.

## Simulated Tello interface

| Methods | Arguments and result |
|---|---|
| `connect()`, `end()` | Open and close a simulated connection. |
| `takeoff()`, `land()` | Start and end the flight. |
| `move_forward`, `move_back`, `move_left`, `move_right`, `move_up`, `move_down` | One integer distance from 20 to 500 centimetres, relative to the aircraft. |
| `rotate_clockwise`, `rotate_counter_clockwise` | One integer angle from 1 to 360 degrees. |
| `send_rc_control(left_right, forward_back, up_down, yaw)` | Four integer control channels from −100 to 100. Each call applies a 0.25-second input. A value of 100 requests 1 m/s on a movement channel or 100°/s on yaw, subject to the flight profile. |
| `get_height()`, `get_battery()`, `get_yaw()` | Simulated height in centimetres, battery percentage, and yaw in degrees. The current battery model reports a constant 100%. |
| `get_frame("forward")`, `get_frame("down")` | One simulated 160 × 120 color frame from the nose or the level, yaw-aligned downward view. |

## Camera and computer vision

Select **Flight Field**, open **Python Lab**, and load a vision example. The yellow line leads to the magenta landing marker. The panel shows the last frame that the script read.

| Example | What the script does |
|---|---|
| [Detect a marker](../examples/python-detect-marker.py) | Flies near the marker and measures the fraction of the frame it covers. |
| [Follow a line](../examples/python-follow-line.py) | Uses the yellow line’s horizontal center to adjust strafe while moving forward. It lands once the end marker comes into view. |
| [Land on a marker](../examples/python-land-on-marker.py) | Follows the line, then adjusts its position in two axes until the marker is centered. |

`frame.width` and `frame.height` report the dimensions. `pixel(frame, x, y)` reads a pixel from top-left-origin coordinates and exposes `.r`, `.g`, `.b`, and `.a` as values from 0 to 255.

`find_color(frame, "yellow")` or `find_color(frame, "magenta")` measures pixels of the selected color. The result exposes `.found`, `.x` (right-positive), `.y` (up-positive in the image), and `.area` (fraction of the image). The position fields range from −1 to 1. A script can capture up to 64 frames and inspect up to 256 pixels or color regions in a run. Captures use the rendered scene and the simulator’s camera geometry.

The square uses the same method names and distance and angle units as DJITelloPy. Aircraft response, RC timing, and telemetry values are simulated. The Python Lab uses its own centimetre-to-metre conversion. Legacy Blockly files retain their existing scene-unit behavior. [DJITelloPy API reference](https://djitellopy.readthedocs.io/en/latest/tello/)

## Runtime choice

Pyodide can run CPython in a browser worker and provides JavaScript interoperability. Hosting it would add runtime assets and require an isolation design for package, storage, and network capabilities. Python Lab uses a local worker that parses a limited flight-oriented Python grammar. It recognizes the Tello import as a declaration and executes the listed simulator commands. Vision uses synthetic pixels from the rendered scene. The grammar gives scripts no browser APIs, filesystem, packages, or network operations. The **Stop and reset** action terminates the worker. [Pyodide worker documentation](https://pyodide.org/en/stable/usage/webworker.html)
