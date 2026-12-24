# Runs before USB starts: what the computer sees. A RadioMaster Pocket's USB joystick in EdgeTX's
# Classic mode, with the same ids, names and report (EdgeTX, radio/src/usb_joystick.cpp,
# HID_JOYSTICK_ClassicReportDesc): 24 buttons, 8 axes of 0 to 2047.
import microcontroller, supervisor, time, usb_cdc, usb_hid, usb_midi

NAME = "Radiomaster Pocket Joystick"
DESCRIPTOR = bytes((
    0x05, 0x01, 0x09, 0x05, 0xA1, 0x01, 0xA1, 0x00,  # generic desktop, game pad
    0x05, 0x09, 0x19, 0x01, 0x29, 0x18, 0x15, 0x00, 0x25, 0x01, 0x95, 0x18, 0x75, 0x01, 0x81, 0x02,
    0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x32, 0x09, 0x33, 0x09, 0x34, 0x09, 0x35, 0x09, 0x36, 0x09, 0x37,
    0x16, 0x00, 0x00, 0x26, 0xFF, 0x07, 0x75, 0x10, 0x95, 0x08, 0x81, 0x02, 0xC0, 0xC0))

supervisor.set_usb_identification("Radiomaster", NAME, 0x1209, 0x4F54)
usb_hid.set_interface_name(NAME)  # Windows names a controller by its interface
usb_midi.disable()
usb_cdc.enable(console=True, data=True)
usb_hid.enable((usb_hid.Device(report_descriptor=DESCRIPTOR, usage_page=1, usage=5,
    report_ids=(0,), in_report_lengths=(19,), out_report_lengths=(0,)),))

# Unplugged for a while (code.py's "u"): the seconds are kept over the restart, once.
away = microcontroller.nvm[0]
if 0 < away <= 30:
    microcontroller.nvm[0] = 0
    time.sleep(away)
