from djitellopy import Tello

drone = Tello()
drone.connect()
drone.takeoff()
drone.move_up(20)
drone.rotate_counter_clockwise(90)
drone.move_forward(310)
drone.rotate_counter_clockwise(90)
forward_cm = 210
drone.move_forward(forward_cm)
drone.land()
drone.end()
