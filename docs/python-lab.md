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

The square uses the same method names and distance and angle units as DJITelloPy. Aircraft response, RC timing, and telemetry values are simulated. The Python Lab uses its own centimetre-to-metre conversion. Legacy Blockly files retain their existing scene-unit behavior. [DJITelloPy API reference](https://djitellopy.readthedocs.io/en/latest/tello/)

## Runtime choice

Pyodide can run CPython in a browser worker and provides JavaScript interoperability. Hosting it would add runtime assets and require an isolation design for package, storage, and network capabilities. Python Lab uses a local worker that parses a limited flight-oriented Python grammar. It recognizes the Tello import as a declaration, executes only the listed simulator commands, and returns numeric telemetry. The grammar gives scripts no browser APIs, filesystem, packages, or network operations. The **Stop** action terminates the worker. [Pyodide worker documentation](https://pyodide.org/en/stable/usage/webworker.html)
