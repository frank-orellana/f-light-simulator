# Builds a whoop's visual model in Blender from its flight spec and look, and exports it as
# glTF. Run through build.ts, as airplane.py:
#
#   blender --background --factory-startup --python quad.py -- spec.json out.glb [previews_dir]
#
# Metres, in the sim's body axes (x right, y up, z forward, origin at the centre of gravity),
# converted to Blender's. The feet (the ducts' bottoms and the battery) sit where the physics'
# contacts are, half the body's height below the origin.
#
# Named objects the renderer looks for: prop_0..prop_3, one per motor, their origin on the
# motor's axis (shown standing still, a faint disc when spinning); outside_*, the canopy,
# camera and antenna, hidden from the FPV camera that sits among them. The camera, lens and
# glass are level and pivot on the camera's centre, for the renderer to tilt.
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
data = json.load(open(args[0]))
OUT, PREVIEWS = args[1], (args[2] if len(args) > 2 else None)
spec, look, detail = data['spec'], data['look'], data['detail']
HIGH = detail == 'high'
ROUND = 48 if HIGH else 20      # segments round a duct
SMALL = 16 if HIGH else 8       # round a motor, hub, lens or tube
BLADE_STEPS = 10 if HIGH else 4  # sections along a blade
LIP_POINTS = 6 if HIGH else 2   # per rounded lip of a duct

quad = look['quad']
A = quad['size'] / 2 / math.sqrt(2)          # each motor's distance along x and z
R_IN = quad['duct'] / 2                       # the duct's inside
R_PROP = spec['prop']['diameter'] / 2
FLOOR = -spec['body']['height'] / 2           # where it stands
TILT = look['cockpit'].get('fpv', {}).get('tilt', 0)
MOTORS = [(A, A), (A, -A), (-A, -A), (-A, A)]  # front right, back right, back left, front left
SPIN = [-1, 1, -1, 1]                          # as quadcopter.ts: about +y


def B(p):
    """Sim body axes (x right, y up, z forward) to Blender's (glTF export maps it back)."""
    return Vector((-p[0], -p[2], p[1]))


# ---- scene and materials ----------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, rgb, rough=0.55, metal=0.0, alpha=1.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if alpha < 1:
        bsdf.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    if glow:
        bsdf.inputs['Emission Color'].default_value = (*rgb, 1)
        bsdf.inputs['Emission Strength'].default_value = glow
    m.diffuse_color = (*rgb, alpha)
    m.use_backface_culling = alpha == 1
    return m


M = {
    'duct': material('duct', look['wing'], rough=0.65),           # soft TPU frame
    'canopy': material('canopy', look['trim'], rough=0.75),
    'board': material('board', look['fuselage'], rough=0.5),
    'bell': material('motor', quad['motor'], rough=0.3, metal=0.7),  # anodised
    'dark': material('dark', (0.03, 0.03, 0.035), rough=0.6),
    'chip': material('chip', (0.12, 0.12, 0.13), rough=0.4),
    'copper': material('copper', (0.75, 0.42, 0.2), rough=0.35, metal=1),
    'metal': material('metal', (0.7, 0.7, 0.72), rough=0.3, metal=1),
    'prop': material('prop', (0.9, 0.92, 0.88), rough=0.15, alpha=0.55),  # clear plastic
    'lens': material('lens', (0.02, 0.03, 0.06), rough=0.05, metal=0.3),
    'battery': material('battery', (0.16, 0.17, 0.19), rough=0.45),
    'label': material('label', (0.85, 0.62, 0.12), rough=0.5),
    'green': material('ledGreen', (0.25, 1, 0.45), glow=6),
    'blue': material('ledBlue', (0.2, 0.5, 1), glow=6),
    'red': material('ledRed', (1, 0.15, 0.1), glow=6),
}


def make(name, verts, faces, mat, smooth=True, origin=None):
    """A mesh object from sim-axis vertices; origin: its pivot (sim axes)."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([B(v) for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)  # the axis change mirrors the winding
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(40))
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if origin is not None:
        frame = Matrix.Translation(B(origin))
        mesh.transform(frame.inverted())
        obj.matrix_world = frame
    return obj


def join(name, parts, mat, smooth=True, origin=None):
    """One object from several (verts, faces) pieces."""
    verts, faces = [], []
    for v, f in parts:
        n = len(verts)
        verts += v
        faces += [tuple(i + n for i in face) for face in f]
    return make(name, verts, faces, mat, smooth, origin)


def loft(sections, closed_ends=True, wrap=False):
    """Faces joining equal-length rings of points; caps the ends, or joins the last ring
    back to the first (wrap)."""
    n = len(sections[0])
    verts = [p for ring in sections for p in ring]
    faces = []
    count = len(sections) if wrap else len(sections) - 1
    for s in range(count):
        t = (s + 1) % len(sections)
        for i in range(n):
            j = (i + 1) % n
            faces.append((s * n + i, s * n + j, t * n + j, t * n + i))
    if closed_ends and not wrap:
        faces.append(tuple(range(n))[::-1])
        faces.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return verts, faces


def cylinder(centre, radius, height, n=SMALL, top_radius=None):
    """Upright, centred on its axis, from centre's height up."""
    x, y, z = centre
    tr = radius if top_radius is None else top_radius
    ring = lambda r, h: [(x + r * math.cos(2 * math.pi * i / n), y + h, z + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    return loft([ring(radius, 0), ring(tr, height)])


def box(centre, size, turn=0.0):
    """A box; turn: about the vertical, rad."""
    cx, cy, cz = centre
    w, h, d = (s / 2 for s in size)
    c, s = math.cos(turn), math.sin(turn)
    pts = []
    for dy in (-h, h):
        for dx, dz in ((-w, -d), (w, -d), (w, d), (-w, d)):
            pts.append((cx + dx * c + dz * s, cy + dy, cz - dx * s + dz * c))
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return pts, faces


def revolve(profile, centre, n=ROUND):
    """A closed (radius, height) outline turned round a vertical axis."""
    x, y, z = centre
    rings = []
    for i in range(n):
        a = 2 * math.pi * i / n
        rings.append([(x + r * math.cos(a), y + h, z + r * math.sin(a)) for r, h in profile])
    return loft(rings, wrap=True)


def tube(path, radius, n=SMALL // 2 + 2):
    """A round tube along a path of points, capped."""
    rings = []
    for k, p in enumerate(path):
        a, b = Vector(path[max(0, k - 1)]), Vector(path[min(len(path) - 1, k + 1)])
        t = (b - a).normalized()
        u = t.cross(Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))).normalized()
        v = t.cross(u)
        rings.append([tuple(Vector(p) + radius * (math.cos(2 * math.pi * i / n) * u + math.sin(2 * math.pi * i / n) * v)) for i in range(n)])
    return loft(rings)


def tilted(piece, about, angle):
    """A piece turned nose up by angle about a sideways axis through `about`."""
    verts, faces = piece
    c, s = math.cos(angle), math.sin(angle)
    out = []
    for x, y, z in verts:
        dy, dz = y - about[1], z - about[2]
        out.append((x, about[1] + dy * c + dz * s, about[2] - dy * s + dz * c))
    return out, faces


# ---- ducts and frame: one soft piece --------------------------------------------------
# Each motor stands on a mount at the feet; its prop turns near the top of a short duct
# (4 mm tall, as on the real one) held up round it by slanting spokes.
MOUNT_LOW, MOUNT_HIGH = FLOOR + 0.0004, FLOOR + 0.0024
BELL_LOW, BELL_HIGH = MOUNT_HIGH, MOUNT_HIGH + 0.006
PROP_Y = BELL_HIGH + 0.0012
DUCT_HIGH = PROP_Y + 0.0012
DUCT_LOW = DUCT_HIGH - 0.004
WALL = 0.0009
LIP = 0.0008  # how far the rounded lips stand out and in
PLATE_Y = FLOOR + 0.009  # the middle plate the board and battery hang from


def duct_profile():
    """The duct's wall in section, closed: inside face up, a rounded top lip, outside face
    down, a rounded bottom lip."""
    pts = [(R_IN, DUCT_LOW + LIP), (R_IN, DUCT_HIGH - LIP)]
    for lo, hi, top in ((DUCT_HIGH - 2 * LIP, DUCT_HIGH, True), (DUCT_LOW, DUCT_LOW + 2 * LIP, False)):
        mid, r0 = (lo + hi) / 2, R_IN + WALL / 2
        for i in range(LIP_POINTS + 1):
            a = math.pi * i / LIP_POINTS
            a = (math.pi - a) if top else (2 * math.pi - a)
            pts.append((r0 + LIP * math.cos(a) * 1.4 + 0.0003, mid + LIP * math.sin(a)))
        if top:
            pts.append((R_IN + WALL, DUCT_HIGH - LIP))
            pts.append((R_IN + WALL, DUCT_LOW + LIP))
    return pts[::-1]


frame = []
for (x, z) in MOTORS:
    frame.append(revolve(duct_profile(), (x, 0, z)))
    frame.append(cylinder((x, MOUNT_LOW, z), 0.006, MOUNT_HIGH - MOUNT_LOW))
    # Spokes from the mount up to the duct's bottom, spread round the arm.
    toward = math.atan2(-x, -z)
    for k in range(4):
        a = toward + 2 * math.pi * k / 4 + math.pi / 4
        inner = (x + math.sin(a) * 0.005, MOUNT_HIGH - 0.001, z + math.cos(a) * 0.005)
        outer = (x + math.sin(a) * (R_IN + 0.0003), DUCT_LOW + 0.0006, z + math.cos(a) * (R_IN + 0.0003))
        frame.append(tube([inner, outer], 0.001, n=6))
    # The arm, from the mount to the middle plate.
    frame.append(tube([(x * 0.8, MOUNT_HIGH - 0.0008, z * 0.8), (x * 0.35, PLATE_Y, z * 0.35)], 0.0018, n=6))
# Where neighbouring ducts touch, a bridge holds them together.
for (x1, z1), (x2, z2) in zip(MOTORS, MOTORS[1:] + MOTORS[:1]):
    mx, mz = (x1 + x2) / 2, (z1 + z2) / 2
    out = math.atan2(mx, mz)
    reach = max(0, R_IN + WALL - math.hypot(x1 - x2, z1 - z2) / 2) + 0.004
    frame.append(box((mx, DUCT_LOW + 0.0008, mz), (0.005, 0.0016, reach), out))
frame.append(box((0, PLATE_Y, 0), (0.03, 0.0018, 0.032)))
join('frame', frame, M['duct'])

# ---- motors and props -----------------------------------------------------------------
for i, (x, z) in enumerate(MOTORS):
    join(f'stator_{i}', [cylinder((x, BELL_LOW, z), 0.0042, 0.0016)], M['dark'])
    join(f'winding_{i}', [cylinder((x, BELL_LOW + 0.0016, z), 0.0043, 0.0012)], M['copper'])
    join(f'bell_{i}', [cylinder((x, BELL_LOW + 0.0028, z), 0.0046, BELL_HIGH - BELL_LOW - 0.0028, top_radius=0.0041)], M['bell'])
    join(f'shaft_{i}', [cylinder((x, BELL_HIGH, z), 0.0006, 0.0012, n=8)], M['metal'])

    # Three blades, swept back and twisted (steep near the hub), on a round hub. Seen from
    # above, each turns the way its motor does.
    pieces = [cylinder((x, PROP_Y - 0.0018, z), 0.0024, 0.0036)]
    sense = SPIN[i]
    for k in range(3):
        base = 2 * math.pi * k / 3 + i * 0.4
        sections = []
        for s in range(BLADE_STEPS + 1):
            t = s / BLADE_STEPS
            r = 0.0018 + (R_PROP - 0.0018) * t
            chord = 0.0042 + 0.0042 * math.sin(math.pi * min(1, t * 1.15)) ** 0.7 if t < 0.97 else 0.0022
            twist = math.radians(32 - 20 * t)
            sweep = 0.35 * t * t  # the tip trails, rad
            ang = base - sense * sweep
            # The section: a thin plate across the chord, leading edge ahead of the turn.
            thick = 0.0007 * (1 - 0.6 * t)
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

# ---- board, battery and LEDs ----------------------------------------------------------
BOARD_Y = FLOOR + 0.0099
join('board', [box((0, BOARD_Y + 0.0008, 0), (0.026, 0.0016, 0.026))], M['board'], smooth=False)
join('chips', [
    box((0.002, BOARD_Y + 0.002, -0.004), (0.007, 0.001, 0.007)),     # the processor
    box((-0.008, BOARD_Y + 0.0019, 0.004), (0.004, 0.0008, 0.005)),   # the receiver
    box((0.008, BOARD_Y + 0.0019, 0.005), (0.003, 0.0008, 0.003)),
    box((0.006, BOARD_Y + 0.0019, -0.01), (0.005, 0.0008, 0.0025)),
], M['chip'], smooth=False)
join('battery', [box((0, FLOOR + 0.0045, -0.003), (0.0165, 0.008, 0.042))], M['battery'])
join('label', [box((0, FLOOR + 0.0045, -0.003), (0.0168, 0.0082, 0.012))], M['label'], smooth=False)
join('ledGreen', [box((0.0115, BOARD_Y + 0.002, 0.009), (0.002, 0.0012, 0.0025)), box((-0.0115, BOARD_Y + 0.002, -0.009), (0.002, 0.0012, 0.0025))], M['green'], smooth=False)
join('ledBlue', [box((0.001, BOARD_Y + 0.002, 0.002), (0.0018, 0.0012, 0.0018))], M['blue'], smooth=False)
join('ledRed', [box((-0.0115, BOARD_Y + 0.002, 0.009), (0.002, 0.0012, 0.0025))], M['red'], smooth=False)

# ---- canopy, camera and antenna (outside only) ----------------------------------------
CAM = (0, FLOOR + 0.022, 0.015)  # the camera's centre
CAM_SIZE = 0.0115
# Built level, pivoting on its centre: the renderer tilts it to the player's camera angle.
join('outside_camera', [box(CAM, (CAM_SIZE, CAM_SIZE, 0.008))], M['dark'], origin=CAM)
barrel = cylinder((0, 0, 0), 0.0045, 0.006)
barrel = ([(x + CAM[0], CAM[1] + z, CAM[2] + 0.004 + y) for x, y, z in barrel[0]], barrel[1])  # pointing forward
join('outside_lens', [barrel], M['dark'], origin=CAM)
glass = cylinder((0, 0, 0), 0.0034, 0.0006)
glass = ([(x + CAM[0], CAM[1] + z, CAM[2] + 0.0101 + y) for x, y, z in glass[0]], glass[1])
join('outside_glass', [glass], M['lens'], origin=CAM)

side = CAM_SIZE / 2 + 0.0012
canopy = []
for sx in (-1, 1):
    # A cheek each side of the camera, down to the board.
    canopy.append(tilted(box((sx * side, CAM[1] - 0.001, CAM[2]), (0.0022, CAM_SIZE + 0.004, 0.0075)), CAM, TILT))
    canopy.append(box((sx * 0.0115, BOARD_Y + 0.0035, 0.001), (0.0024, 0.004, 0.03)))  # rails along the board
# Arches: round the camera's top, and a loop from it back over the board to the antenna.
arch = lambda z, h, w, y0: [(w * math.cos(math.pi * i / 12), y0 + h * math.sin(math.pi * i / 12), z) for i in range(13)]
canopy.append(tube(arch(CAM[2] - 0.006, 0.0075, side, BOARD_Y + 0.0045), 0.0013))
canopy.append(tube(arch(-0.009, 0.006, 0.0115, BOARD_Y + 0.004), 0.0013))
top = CAM[1] + CAM_SIZE / 2
loop = [(0, top - 0.001 + 0.0025 * math.sin(math.pi * i / 10), CAM[2] - 0.003 - 0.022 * i / 10) for i in range(11)]
canopy.append(tube(loop, 0.0012))
join('outside_canopy', canopy, M['canopy'])
join('outside_antenna', [cylinder((0.002, BOARD_Y + 0.004, -0.004), 0.0018, 0.026, n=10, top_radius=0.0015)], M['dark'])

# ---- export ---------------------------------------------------------------------------
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
                          export_cameras=False, export_lights=False)
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
print(f'MODEL {OUT} objects={len(bpy.data.objects)} triangles={tris} bytes={os.path.getsize(OUT)}')

# ---- previews -------------------------------------------------------------------------
if PREVIEWS:
    os.makedirs(PREVIEWS, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x, scene.render.resolution_y = 960, 600
    world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.7, 0.9, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
    scene.world = world
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4
    sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(30))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 50
    cam.data.clip_start = 0.001
    scene.collection.objects.link(cam)
    scene.camera = cam
    target = B((0, FLOOR + 0.012, 0))
    for name, at in (('front', (0.08, 0.07, 0.12)), ('side', (0.17, 0.02, 0)), ('rear', (-0.08, 0.09, -0.12)), ('top', (0.001, 0.2, 0.002))):
        cam.location = B(at)
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEWS, f'{detail}-{name}.png')
        bpy.ops.render.render(write_still=True)
    print('PREVIEWS', PREVIEWS)
