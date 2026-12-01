from djitellopy import Tello

drone = Tello()
drone.connect()
drone.takeoff()
drone.move_forward(100)
frame = drone.get_frame("down")
marker = find_color(frame, "magenta")
print("Frame", frame.width, "x", frame.height)
if marker.found:
    print("Marker detected")
    print("Coverage percent", round(marker.area * 100))
else:
    print("Marker outside the frame")
drone.land()
drone.end()
