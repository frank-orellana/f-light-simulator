# Builds an open-prop racing quad's visual model in Blender from its flight spec and look, and
# exports it as glTF. Run through build.ts; the shared pieces are in parts.py. Modelled on the
# common ready-to-fly five-inch racers: a carbon X frame, the battery strapped underneath, a
# moulded pod over the stack with the camera in its nose, the video antenna sticking up behind.
#
# The battery's bottom sits where the physics' contacts are, half the body's height below the
# origin; the arms lie on top of the battery.
#
# Named objects the renderer looks for: prop_0..prop_3, one per motor, their origin on the
# motor's axis (shown standing still, a faint disc when spinning); outside_*, the pod, camera
# and antenna, hidden from the FPV camera that sits among them. The camera, lens and glass are
# level and pivot on the camera's centre, for the renderer to tilt.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parts import *  # noqa: F401,F403 (bpy, Vector, the args and the mesh pieces)

BLADE_STEPS = 12 if HIGH else 5  # sections along a blade
POD_ROUND = 20 if HIGH else 8    # points round the pod's arch

quad = look['quad']
A = quad['size'] / 2 / math.sqrt(2)          # each motor's distance along x and z
R_ARM = quad['size'] / 2                      # centre to motor
R_PROP = spec['prop']['diameter'] / 2
FLOOR = -spec['body']['height'] / 2           # where it stands: the battery's bottom
TILT = look['cockpit'].get('fpv', {}).get('tilt', 0)
MOTORS = [(A, A), (A, -A), (-A, -A), (-A, A)]  # front right, back right, back left, front left
SPIN = [-1, 1, -1, 1]                          # as quadcopter.ts: about +y

M = {
    'carbon': material('carbon', look['wing'], rough=0.35, metal=0.2),
    'pod': material('pod', look['trim'], rough=0.7),               # moulded TPU
    'bell': material('motor', quad['motor'], rough=0.35, metal=0.6),
    'led': material('ledRed', (1, 0.08, 0.05), rough=0.4, glow=2),  # the motors' LED bases
    'dark': material('dark', (0.03, 0.03, 0.035), rough=0.6),
    'metal': material('metal', (0.7, 0.7, 0.72), rough=0.3, metal=1),
    'gold': material('gold', (0.85, 0.65, 0.3), rough=0.3, metal=1),
    'prop': material('prop', quad.get('prop', (0.9, 0.92, 0.88)), rough=0.2, alpha=0.75),
    'lens': material('lens', (0.02, 0.03, 0.06), rough=0.05, metal=0.3),
    'battery': material('battery', (0.16, 0.17, 0.19), rough=0.45),
    'label': material('label', (0.72, 0.74, 0.78), rough=0.4, metal=0.5),
    'red': material('red', (0.8, 0.08, 0.06), rough=0.6),         # straps and camera mount
    'yellow': material('yellow', (0.95, 0.75, 0.1), rough=0.45),  # the XT60 plug
}


def slab(outline, y0, y1):
    """A convex outline of (x, z) points, extruded from y0 up to y1."""
    return loft([[(x, y0, z) for x, z in outline], [(x, y1, z) for x, z in outline]])


# ---- battery and straps ---------------------------------------------------------------
STRAP = 0.0012
BAT_LOW, BAT_HIGH = FLOOR + STRAP, -0.003
BAT = (0.035, 0.074)  # width, length
join('battery', [box((0, (BAT_LOW + BAT_HIGH) / 2, -0.003), (BAT[0], BAT_HIGH - BAT_LOW, BAT[1]))], M['battery'], smooth=False)
join('label', [box((0, (BAT_LOW + BAT_HIGH) / 2, -0.008), (BAT[0] + 0.0004, BAT_HIGH - BAT_LOW + 0.0004, 0.03))], M['label'], smooth=False)
straps = []
for z in (-0.027, 0.02):
    straps.append(box((0, FLOOR + STRAP / 2, z), (BAT[0] + 2 * STRAP, STRAP, 0.012)))
    for sx in (-1, 1):
        straps.append(box((sx * (BAT[0] / 2 + STRAP / 2), (FLOOR + 0.002) / 2, z), (STRAP, 0.002 - FLOOR, 0.012)))
join('straps', straps, M['red'], smooth=False)

# ---- frame: one carbon plate, arms and motor mounts ------------------------------------
PLATE_LOW, PLATE_HIGH = BAT_HIGH, BAT_HIGH + 0.003
ARM_HIGH = BAT_HIGH + 0.005  # 5 mm arms
frame = []
corner = lambda sx, sz, r=0.006, n=6: [(sx * (0.019 - r) + sx * r * math.cos(a), sz * (0.05 - r) + sz * r * math.sin(a))
                                       for a in (math.pi / 2 * k / n for k in range(n + 1))]
plate = corner(1, 1)[::-1] + corner(-1, 1) + corner(-1, -1)[::-1] + corner(1, -1)
frame.append(slab(sorted(plate, key=lambda p: math.atan2(p[1], p[0])), PLATE_LOW, PLATE_HIGH))
for x, z in MOTORS:
    d = Vector((x, z)).normalized()
    n = Vector((-d.y, d.x))
    # Wide where it meets the plate, narrowing out to the motor, a little past its axis.
    pts = [(0.012, 0.012), (0.012, -0.012), (R_ARM + 0.006, -0.0075), (R_ARM + 0.006, 0.0075)]
    outline = [(d.x * r + n.x * w, d.y * r + n.y * w) for r, w in pts]
    frame.append(slab(outline, PLATE_LOW, ARM_HIGH))
    frame.append(cylinder((x, PLATE_LOW, z), 0.0155, ARM_HIGH - PLATE_LOW, n=SMALL * 2))  # the mount
join('frame', frame, M['carbon'], smooth=False)

# The motor wires, sleeved, along each arm.
join('wires', [tube([(x * 0.18, ARM_HIGH + 0.0018, z * 0.18), (x * 0.82, ARM_HIGH + 0.0018, z * 0.82)], 0.0022)
               for x, z in MOTORS], M['dark'])

# ---- motors and props (2306: 23 mm stator, 28 mm bell) ----------------------------------
LED_HIGH = ARM_HIGH + 0.0035
BELL_LOW, BELL_HIGH = LED_HIGH + 0.0025, LED_HIGH + 0.0125
PROP_Y = BELL_HIGH + 0.0035
for i, (x, z) in enumerate(MOTORS):
    join(f'led_{i}', [cylinder((x, ARM_HIGH, z), 0.0135, LED_HIGH - ARM_HIGH, n=SMALL * 2)], M['led'])
    join(f'stator_{i}', [cylinder((x, LED_HIGH, z), 0.0118, BELL_LOW - LED_HIGH, n=SMALL * 2)], M['dark'])
    join(f'bell_{i}', [cylinder((x, BELL_LOW, z), 0.0138, BELL_HIGH - BELL_LOW, n=SMALL * 2, top_radius=0.0128)], M['bell'])
    join(f'shaft_{i}', [cylinder((x, BELL_HIGH, z), 0.0025, 0.0125, n=8)], M['metal'])
    join(f'nut_{i}', [cylinder((x, PROP_Y + 0.0035, z), 0.0045, 0.005, n=6)], M['dark'], smooth=False)

    # Three blades, swept back hard and twisted (steep near the hub), on a round hub. Seen
    # from above, each turns the way its motor does.
    pieces = [cylinder((x, PROP_Y - 0.0035, z), 0.0068, 0.007)]
    sense = SPIN[i]
    for k in range(3):
        base = 2 * math.pi * k / 3 + i * 0.5
        sections = []
        for s in range(BLADE_STEPS + 1):
            t = s / BLADE_STEPS
            r = 0.006 + (R_PROP - 0.006) * t
            chord = 0.011 + 0.009 * math.sin(math.pi * min(1, t * 1.1)) ** 0.8 if t < 0.95 else 0.007
            if t > 0.8:
                chord *= 1 - (t - 0.8) * 2.5  # a rounded, narrow tip
            twist = math.radians(30 - 20 * t)
            sweep = 0.5 * t * t  # the tip trails, rad
            ang = base - sense * sweep
            # The section: a thin plate across the chord, leading edge ahead of the turn.
            thick = 0.0018 * (1 - 0.6 * t)
            ring = []
            for cx, cy in ((-0.5, 0), (-0.2, thick), (0.5, thick * 0.3), (0.5, 0), (-0.2, -thick * 0.4)):
                ex, ey = cx * chord, cy
                lead = ex * math.cos(twist) - ey * math.sin(twist)  # along the turn
                up = ex * math.sin(twist) + ey * math.cos(twist)
                tx, tz = -math.sin(ang) * sense, math.cos(ang) * sense  # direction of turn
                ring.append((x + r * math.cos(ang) + lead * tx, PROP_Y + up * 0.6, z + r * math.sin(ang) + lead * tz))
            sections.append(ring)
        pieces.append(loft(sections))
    join(f'prop_{i}', pieces, M['prop'], origin=(x, PROP_Y, z))

# ---- pod, camera and antenna (outside only) ---------------------------------------------
# The pod: rounded sections from its tail to its nose, tallest over the camera.
POD_LOW = PLATE_HIGH
POD = [  # z, half width, top
    (-0.048, 0.009, 0.012), (-0.04, 0.014, 0.022), (-0.025, 0.0175, 0.031), (-0.005, 0.019, 0.039),
    (0.015, 0.0195, 0.045), (0.028, 0.019, 0.045), (0.034, 0.0175, 0.043),
]


def arch(z, w, top, p=3.0):
    """A superellipse arch from one side's foot over the top to the other's."""
    pts = []
    for k in range(POD_ROUND + 1):
        a = math.pi * k / POD_ROUND
        c, s = math.cos(a), math.sin(a)
        pts.append((w * math.copysign(abs(c) ** (2 / p), c), POD_LOW + (top - POD_LOW) * abs(s) ** (2 / p), z))
    return pts


pod = [loft([arch(*s) for s in POD])]
# The hood round the camera: a cheek each side and a brow over it.
CAM = (0, 0.027, 0.042)  # the camera's centre: 5 mm over the props, so the front ones show low in its view
CAM_SIZE = 0.019
for sx in (-1, 1):
    pod.append(box((sx * 0.0128, 0.029, 0.042), (0.003, 0.026, 0.016)))
pod.append(box((0, 0.0425, 0.041), (0.0286, 0.003, 0.014)))
join('outside_pod', pod, M['pod'])
join('outside_mount', [box((0, POD_LOW + 0.0055, 0.043), (0.02, 0.011, 0.014))], M['red'], smooth=False)

# Built level, pivoting on its centre: the renderer tilts it to the player's camera angle.
join('outside_camera', [box(CAM, (CAM_SIZE, CAM_SIZE, 0.016))], M['dark'], origin=CAM)
forward = lambda piece, dz: ([(x + CAM[0], CAM[1] + z, CAM[2] + dz + y) for x, y, z in piece[0]], piece[1])
join('outside_lens', [forward(cylinder((0, 0, 0), 0.007, 0.009), 0.008)], M['dark'], origin=CAM)
join('outside_glass', [forward(cylinder((0, 0, 0), 0.0055, 0.0006), 0.0172)], M['lens'], origin=CAM)

# The video antenna out of the pod's back, leaning back a little, with its red cap.
ANT = [(0, 0.022, -0.037), (0, 0.045, -0.041), (0, 0.06, -0.044)]
join('outside_antennaBase', [cylinder((0, 0.018, -0.037), 0.004, 0.008, n=6)], M['gold'], smooth=False)
join('outside_antenna', [tube(ANT, 0.0018)], M['dark'])
cap = cylinder((0, 0, 0), 0.0045, 0.014, n=SMALL)
join('outside_antennaCap', [([(x + ANT[-1][0], y + ANT[-1][1], z + ANT[-1][2]) for x, y, z in cap[0]], cap[1])], M['red'])

# The battery lead's XT60 plug, lying beside the pod at the back.
join('xt60', [box((0.027, ARM_HIGH + 0.005, -0.04), (0.0155, 0.008, 0.016), turn=0.6)], M['yellow'], smooth=False)
join('lead', [tube([(0.012, ARM_HIGH + 0.004, -0.03), (0.022, ARM_HIGH + 0.005, -0.036)], 0.003)], M['dark'])

export()
previews((0, 0, 0), (('front', (0.22, 0.18, 0.33)), ('side', (0.45, 0.05, 0)), ('rear', (-0.22, 0.24, -0.33)), ('top', (0.001, 0.55, 0.002))))
