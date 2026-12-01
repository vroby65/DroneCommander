from djitellopy import Tello

drone = Tello()
drone.connect()
drone.takeoff()
for step in range(24):
    frame = drone.get_frame("down")
    marker = find_color(frame, "magenta")
    if marker.found:
        print("End marker detected")
        break
    line = find_color(frame, "yellow")
    if not line.found:
        print("Line outside the frame")
        break
    drone.send_rc_control(round(line.x * 75), 40, 0, 0)
drone.land()
drone.end()
