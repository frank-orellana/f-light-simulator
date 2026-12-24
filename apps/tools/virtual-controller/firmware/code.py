# Moves the controller as told on the second serial port, one command a line, each answered:
#   s A1 .. A8 BUTTONS   the axes, 0 to 2047, and the buttons as a hex mask: "ok"
#   u SECONDS            unplugged for 1 to 30 s, then back at rest: "ok" first
import microcontroller, struct, time, usb_cdc, usb_hid

pad, port = usb_hid.devices[0], usb_cdc.data
port.timeout = 0
port.write_timeout = 0.2
axes, buttons = [1024, 1024, 0, 1024, 1024, 1024, 1024, 1024], 0  # centred, no power
line, sent = b"", 0

def send():
    pad.send_report(struct.pack("<BBB8H", buttons & 255, buttons >> 8 & 255, buttons >> 16 & 255, *axes))

def do(words):
    global axes, buttons
    if words[0] == "s" and len(words) == 10:
        wanted = [int(w) for w in words[1:9]]
        if min(wanted) < 0 or max(wanted) > 2047:
            raise ValueError("an axis is outside 0 to 2047")
        axes, buttons = wanted, int(words[9], 16)
        send()
    elif words[0] == "u" and len(words) == 2 and 0 < int(words[1]) <= 30:
        microcontroller.nvm[0] = int(words[1])
        port.write(b"ok\n")
        time.sleep(0.1)
        microcontroller.reset()
    else:
        raise ValueError("unknown command")

while True:
    if port.in_waiting:
        line += port.read(port.in_waiting)
        while b"\n" in line:
            one, line = line.split(b"\n", 1)
            try:
                do(one.decode().split())
                port.write(b"ok\n")
            except Exception as e:
                port.write(b"error " + str(e).encode() + b"\n")
    if time.monotonic() - sent > 0.02:  # a radio sends all the time
        try:
            send()
        except OSError:
            pass  # nothing listens yet
        sent = time.monotonic()
