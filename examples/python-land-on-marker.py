from djitellopy import Tello

drone = Tello()
drone.connect()
drone.takeoff()
centered = 0
for step in range(32):
    frame = drone.get_frame("down")
    marker = find_color(frame, "magenta")
    if marker.found:
        if abs(marker.x) < 0.10 and abs(marker.y) < 0.10:
            centered = 1
            break
        drone.send_rc_control(round(marker.x * 90), round(marker.y * 90), 0, 0)
    else:
        line = find_color(frame, "yellow")
        if not line.found:
            break
        drone.send_rc_control(round(line.x * 75), 40, 0, 0)
if centered == 1:
    print("Marker centered. Landing.")
else:
    print("Marker not centered. Landing here.")
drone.land()
drone.end()
