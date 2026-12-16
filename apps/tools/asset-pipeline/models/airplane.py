# Builds an airplane's visual model in Blender from its flight spec, and exports it as glTF.
#
#   blender --background --factory-startup --python airplane.py -- spec.json out.glb [previews_dir]
#
# Run through build.ts, which writes spec.json from packages/core (the same numbers the
# physics uses) and picks the detail level. Everything is in metres, in the sim's body axes
# (x right, y up, z forward, origin at the centre of gravity), converted to Blender's.
#
# Moving parts are separate objects whose origin sits on the hinge line, with the hinge
# along the object's local X axis: aileron_L, aileron_R, flap_L, flap_R (if it has flaps),
# elevator, rudder. The prop spins
# about its local Z axis (forward).
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
data = json.load(open(args[0]))
OUT, PREVIEWS = args[1], (args[2] if len(args) > 2 else None)
spec, look, detail = data['spec'], data['look'], data['detail']
HIGH = detail == 'high'
AIRFOIL_POINTS = 32 if HIGH else 10   # per surface (upper or lower)
SECTION_POINTS = 8 if HIGH else 3     # per rounded corner of the fuselage
STATION_STEPS = 3 if HIGH else 1      # loft steps between fuselage stations
WHEEL_SEGMENTS = 32 if HIGH else 10
# Small details (windows, wheels, prop blades, gaps) are sized for an RC trainer's 14 cm wide
# fuselage and scale with the fuselage width: 1 for the Cadet, about 8 for a full-size tourer.
S = spec['body']['width'] / 0.14


def B(p):
    """Sim body axes (x right, y up, z forward) to Blender's (glTF export maps it back)."""
    return Vector((-p[0], -p[2], p[1]))


# ---- scene and materials ----------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, rgb, rough=0.55, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*rgb, 1)
    m.use_backface_culling = True  # single-sided: the cockpit camera sits inside the fuselage
    # The renderer hides glass in cockpit view, so the pilot looks out through the windows.
    return m


M = {
    'body': material('fuselage', look['fuselage']),
    'wing': material('wing', look['wing']),
    'trim': material('trim', look['trim']),
    'glass': material('glass', (0.05, 0.07, 0.1), rough=0.1),
    'rubber': material('rubber', (0.03, 0.03, 0.03), rough=0.9),
    'metal': material('metal', (0.6, 0.6, 0.62), rough=0.35, metal=1),
    'prop': material('prop', (0.08, 0.08, 0.08), rough=0.4),
}


def make(name, verts, faces, mat, smooth=True, origin=None, basis=None):
    """A mesh object from sim-axis vertices. origin/basis: the object's frame (sim axes)."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([B(v) for v in verts], [], faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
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
        if basis is not None:
            x, y = B(basis[0]).normalized(), B(basis[1]).normalized()
            z = x.cross(y)
            frame = frame @ Matrix((x, y, z)).transposed().to_4x4()
        mesh.transform(frame.inverted())
        obj.matrix_world = frame
    return obj


def loft(sections, closed_ends=True):
    """Faces joining equal-length rings of points; caps the first and last ring."""
    n = len(sections[0])
    verts = [p for ring in sections for p in ring]
    faces = []
    for s in range(len(sections) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((s * n + i, s * n + j, (s + 1) * n + j, (s + 1) * n + i))
    if closed_ends:
        faces.append(tuple(range(n)))
        faces.append(tuple(range((len(sections) - 1) * n, len(sections) * n)))
    return verts, faces


# ---- airfoils ---------------------------------------------------------------------------
def airfoil(kind, thickness=0.12):
    """Closed outline (x along the chord 0..1 from the leading edge, y up), trailing edge first."""
    xs = [(1 - math.cos(math.pi * i / AIRFOIL_POINTS)) / 2 for i in range(AIRFOIL_POINTS + 1)]
    half = lambda x: 5 * thickness * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2
                                      + 0.2843 * x ** 3 - 0.1036 * x ** 4)  # NACA 4-digit
    if kind == 'flatBottom':     # Clark Y-like: flat from 30% of the chord back
        upper = [2 * half(x) * 0.85 for x in xs]
        lower = [-half(x) * 0.3 * max(0, 1 - x / 0.3) for x in xs]
    elif kind == 'semiSymmetric':
        upper = [half(x) * 1.25 for x in xs]
        lower = [-half(x) * 0.75 for x in xs]
    else:                        # symmetric, and thin flat-plate tails
        upper = [half(x) for x in xs]
        lower = [-half(x) for x in xs]
    top = [(x, y) for x, y in zip(xs, upper)][::-1]         # trailing edge to leading edge
    bottom = [(x, y) for x, y in zip(xs, lower)][1:-1]       # back to the trailing edge
    return top + bottom


def cut(outline, start, end):
    """The part of a closed airfoil outline between two chord fractions, as a closed outline
    (upper surface from `end` forward, then lower surface back to `end`)."""
    lead = outline.index(min(outline, key=lambda p: p[0]))
    top = outline[:lead + 1][::-1]           # leading edge to trailing edge, upper
    bottom = outline[lead:] + [outline[0]]   # leading edge to trailing edge, lower

    def at(points, x):
        for a, b in zip(points, points[1:]):
            if a[0] <= x <= b[0]:
                t = (x - a[0]) / max(1e-9, b[0] - a[0])
                return (x, a[1] + t * (b[1] - a[1]))
        return points[-1]

    def part(points):
        return [at(points, start)] + [p for p in points if start < p[0] < end] + [at(points, end)]
    up, low = part(top), part(bottom)
    if start == 0:
        low = low[1:]  # the leading edge is already in the upper surface
    return up[::-1] + low


def surface_section(outline, lead, chord, frac, along, normal, back):
    """Places a 2D airfoil (x: chord fraction, y: thickness) in sim axes."""
    return [tuple(lead[k] + (p[0] * chord) * back[k] + p[1] * chord * normal[k] for k in range(3))
            for p in outline]


def panel(name, mat, outline, root_lead, tip_lead, root_chord, tip_chord, normal, origin=None, basis=None):
    back = (0, 0, -1)
    rings = [surface_section(outline, root_lead, root_chord, 0, None, normal, back),
             surface_section(outline, tip_lead, tip_chord, 0, None, normal, back)]
    v, f = loft(rings)
    return make(name, v, f, mat, origin=origin, basis=basis)


# ---- wing ---------------------------------------------------------------------------------
wing = spec['wing']
w_chord, w_half = wing['chord'], wing['span'] / 2
w_dih = wing.get('dihedral', 0)
w_lead_z = wing['at'][2] + 0.25 * w_chord
w_y = wing['at'][1]
foil = airfoil(wing.get('airfoil', 'symmetric'))
ail = wing['aileron']
hinge = 1 - ail['chord']
ail_from = w_half * (1 - ail.get('span', 0.5))
fixed_foil = cut(foil, 0, hinge)
moving_foil = [((p[0] - hinge) / ail['chord'], p[1] / ail['chord']) for p in cut(foil, hinge, 1)]
# Flaps: on the inner span, from the root up to the ailerons.
flap = wing.get('flap')
if flap:
    f_hinge = 1 - flap['chord']
    flap_fixed = cut(foil, 0, f_hinge)
    flap_foil = [((p[0] - f_hinge) / flap['chord'], p[1] / flap['chord']) for p in cut(foil, f_hinge, 1)]


def along_wing(side, d):
    return (side * d * math.cos(w_dih), w_y + d * math.sin(w_dih), w_lead_z)


for side, tag in ((1, 'R'), (-1, 'L')):
    normal = (-side * math.sin(w_dih), math.cos(w_dih), 0)
    root, mid, tip = along_wing(side, 0), along_wing(side, ail_from), along_wing(side, w_half)
    panel(f'wing_{tag}_inner', M['wing'], flap_fixed if flap else foil, root, mid, w_chord, w_chord, normal)
    panel(f'wing_{tag}_outer', M['wing'], fixed_foil, mid, tip, w_chord, w_chord, normal)
    span_dir = (side * math.cos(w_dih), math.sin(w_dih), 0)

    def hinged(name, mat, outline, start, end, at):
        """A moving surface behind the wing at chord fraction at, in its own frame: origin on
        the hinge line, local X along it."""
        lead_a = tuple(start[k] + (0, 0, -at * w_chord)[k] for k in range(3))
        lead_b = tuple(end[k] + (0, 0, -at * w_chord)[k] for k in range(3))
        centre = tuple((lead_a[k] + lead_b[k]) / 2 for k in range(3))
        chord = (1 - at) * w_chord
        panel(name, mat, outline, lead_a, lead_b, chord, chord, normal, origin=centre, basis=(span_dir, normal))

    hinged(f'aileron_{tag}', M['trim'], moving_foil, mid, tip, hinge)
    if flap:
        hinged(f'flap_{tag}', M['wing'], flap_foil, root, mid, f_hinge)

# ---- tail -----------------------------------------------------------------------------
thin = airfoil('symmetric', 0.08)
stab = spec['stabiliser']
s_chord, s_half = stab['chord'], stab['span'] / 2
s_lead_z = stab['at'][2] + 0.25 * s_chord
s_y = stab['at'][1]
elev = stab['elevator']
s_hinge = 1 - elev['chord']
s_fixed = cut(thin, 0, s_hinge)
s_moving = [((p[0] - s_hinge) / elev['chord'], p[1] / elev['chord']) for p in cut(thin, s_hinge, 1)]
taper = 0.75  # tip chord / root chord, for the looks; same area as the spec's rectangle
s_root, s_tip = s_chord * 2 / (1 + taper), s_chord * 2 * taper / (1 + taper)
up = (0, 1, 0)
for tag, sx in (('R', 1), ('L', -1)):
    panel(f'stabiliser_{tag}', M['trim'], s_fixed, (0, s_y, s_lead_z), (sx * s_half, s_y, s_lead_z - (s_root - s_tip) * 0.3),
          s_root, s_tip, up)  # the outline is in fractions of the whole chord
# One elevator across both halves (the fin's rudder clears it).
e_lead_root = (0, s_y, s_lead_z - s_root * s_hinge)
elev_parts = []
for sx in (1, -1):
    tip_lead = (sx * s_half, s_y, s_lead_z - (s_root - s_tip) * 0.3 - s_tip * s_hinge)
    rings = [surface_section(s_moving, e_lead_root, s_root * elev['chord'], 0, None, up, (0, 0, -1)),
             surface_section(s_moving, tip_lead, s_tip * elev['chord'], 0, None, up, (0, 0, -1))]
    elev_parts.append(loft(rings))
verts, faces = [], []
for v, f in elev_parts:
    faces += [tuple(i + len(verts) for i in face) for face in f]
    verts += v
make('elevator', verts, faces, M['trim'], origin=e_lead_root, basis=((1, 0, 0), up))

fin = spec.get('fin')
if fin:
    f_chord, f_height = fin['chord'], fin['height']
    rud = fin['rudder']
    f_hinge = 1 - rud['chord']
    f_root, f_tip = f_chord * 2 / (1 + 0.6), f_chord * 2 * 0.6 / (1 + 0.6)
    f_lead_z = fin['at'][2] + 0.25 * f_chord
    base_y, top_y = fin['at'][1] - 0.02 * S, fin['at'][1] + f_height
    hinge_z = f_lead_z - f_root * f_hinge
    side_n = (1, 0, 0)
    # The fixed fin: swept leading edge, straight hinge line.
    f_fixed = cut(thin, 0, 1)
    def fin_ring(y, lead_z):
        c = lead_z - hinge_z
        return [(p[1] * c, y, lead_z - p[0] * c) for p in f_fixed]
    v, f = loft([fin_ring(base_y, f_lead_z + 0.02 * S), fin_ring(top_y, hinge_z + f_tip * f_hinge)])
    make('fin', v, f, M['trim'])
    r_root = f_root * rud['chord']
    def rud_ring(y, c):
        return [(p[1] * c / 1.5, y, hinge_z - p[0] * c) for p in [((q[0] - f_hinge) / rud['chord'], q[1] / rud['chord']) for q in cut(thin, f_hinge, 1)]]
    v, f = loft([rud_ring(base_y, r_root), rud_ring(top_y, f_tip * rud['chord'])])
    make('rudder', v, f, M['trim'], origin=(0, (base_y + top_y) / 2, hinge_z), basis=((0, 1, 0), (1, 0, 0)))

# ---- fuselage ---------------------------------------------------------------------------
body = spec['body']
L, W, H = body['length'], body['width'], body['height']
nose_z = spec['motor']['at'][2] - 0.03 * S
tail_z = min(-L / 2, stab['at'][2] - 0.75 * s_chord) - 0.01 * S
cabin_top = w_y - 0.005 * S  # the wing sits on the cabin
# Stations: z, width, height, centre height. A boxy trainer: cowl, cabin up to the wing,
# then a straight taper to the tail post.
stations = [
    (nose_z, W * 0.72, H * 0.72, -0.005 * S),
    (nose_z - 0.06 * S, W * 0.92, H * 0.9, 0),
    (w_lead_z + 0.12 * S, W, H, 0),
    (w_lead_z, W, cabin_top + H / 2, (cabin_top - H / 2) / 2),
    (w_lead_z - w_chord, W, cabin_top + H / 2, (cabin_top - H / 2) / 2),
    (w_lead_z - w_chord - 0.12 * S, W * 0.85, H * 0.8, 0.0),
    (tail_z, W * 0.22, H * 0.3, s_y + 0.01 * S),
]


def ring(z, w, h, cy):
    r = min(w, h) * 0.28
    pts = []
    for cx, cyy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(SECTION_POINTS + 1):
            a = math.radians(a0 + 90 * i / SECTION_POINTS)
            pts.append((cx + r * math.cos(a), cy + cyy + r * math.sin(a), z))
    return pts


def body_part(name, part):
    rings = []
    for a, b in zip(part, part[1:]):
        for s in range(STATION_STEPS):
            t = s / STATION_STEPS
            rings.append(ring(*(a[k] + (b[k] - a[k]) * t for k in range(4))))
    rings.append(ring(*part[-1]))
    v, f = loft(rings)
    make(name, v, f, M['body'])


# Two closed pieces meeting at the windscreen's foot: the cowl, and the cabin with the tail.
# The cockpit camera sits inside the cabin, where single-sided faces vanish, but outside the
# cowl, so the pilot sees the nose ahead.
body_part('cowl', stations[:3])
body_part('fuselage', stations[2:])

# Windows: a windscreen from the cowl up to the wing, and a side window each side.
def slab(name, corners, mat, thickness=0.004 * S):
    """A thin plate from 4 corners (sim axes), pushed out along its own normal."""
    a, b, c, d = (Vector(p) for p in corners)
    n = (b - a).cross(d - a).normalized() * thickness
    verts = [tuple(p) for p in (a, b, c, d)] + [tuple(p + n) for p in (a, b, c, d)]
    faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return make(name, verts, faces, mat, smooth=False)


z0, z1 = w_lead_z + 0.11 * S, w_lead_z + 0.005 * S
y0, y1 = H / 2 - 0.004 * S, cabin_top + 0.001 * S
slab('windscreen', [(-W * 0.38, y0, z0), (W * 0.38, y0, z0), (W * 0.38, y1, z1), (-W * 0.38, y1, z1)], M['glass'])
for sx in (1, -1):
    x = sx * (W / 2 + 0.001 * S)
    slab(f'window_{"R" if sx > 0 else "L"}', [(x, 0.0, w_lead_z + 0.06 * S), (x, 0.0, w_lead_z - 0.12 * S),
                                            (x, cabin_top - 0.012 * S, w_lead_z - 0.10 * S), (x, cabin_top - 0.012 * S, w_lead_z + 0.03 * S)], M['glass'])

# ---- motor, spinner and prop ----------------------------------------------------------
motor = spec['motor']
prop_at = motor['at']
D = motor['prop']['diameter']
seg = WHEEL_SEGMENTS
spin_r, spin_len = W * 0.24, 0.06 * S
cone = [[(spin_r * (1 - t) * math.cos(2 * math.pi * i / seg), prop_at[1] + spin_r * (1 - t) * math.sin(2 * math.pi * i / seg),
          prop_at[2] - 0.005 * S + spin_len * t) for i in range(seg)] for t in (0, 0.35, 0.7, 0.93)]
v, f = loft(cone)
make('spinner', v, f, M['trim'])
# Two twisted blades around the prop hub, in the prop's frame (spins about local Z).
blade_v, blade_f = [], []
for sgn in (1, -1):
    rings = []
    for i in range(6 if HIGH else 3):
        r = 0.015 * S + (D / 2 - 0.015 * S) * i / ((6 if HIGH else 3) - 1)
        c = 0.028 * S * (1 - 0.55 * (r / (D / 2)) ** 2)
        pitch = math.atan2(motor['prop']['pitch'], 2 * math.pi * max(r, 0.03 * S))
        t = 0.002 * S
        outline = [(-0.5 * c, 0), (0.5 * c, t), (0.5 * c, -t), (-0.5 * c, -t)]
        pts = []
        for (u, w) in outline:
            # Chord across the spin direction, tilted by the blade angle.
            cx, cz = u * math.cos(pitch) - w * math.sin(pitch), u * math.sin(pitch) + w * math.cos(pitch)
            pts.append((cx * sgn, prop_at[1] + sgn * r, prop_at[2] + cz))
        rings.append(pts)
    v, f = loft(rings)
    blade_f += [tuple(i + len(blade_v) for i in face) for face in f]
    blade_v += v
make('prop', blade_v, blade_f, M['prop'], smooth=False, origin=tuple(prop_at), basis=((1, 0, 0), (0, 1, 0)))

# ---- landing gear ---------------------------------------------------------------------
gear_y = -data['restHeight']  # the ground, parked: the springs have settled a little


def wheel(name, centre, radius, width):
    rings = []
    for t, r in ((-0.5, 0.75), (-0.42, 1), (0.42, 1), (0.5, 0.75)):
        rings.append([(centre[0] + t * width, centre[1] + r * radius * math.cos(2 * math.pi * i / seg),
                       centre[2] + r * radius * math.sin(2 * math.pi * i / seg)) for i in range(seg)])
    v, f = loft(rings)
    return make(name, v, f, M['rubber'])


def rod(name, a, b, radius, mat):
    a, b = Vector(a), Vector(b)
    axis = (b - a).normalized()
    side = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))).normalized()
    up2 = axis.cross(side)
    n = 6 if HIGH else 4
    ringpts = lambda c: [tuple(c + radius * (math.cos(2 * math.pi * i / n) * side + math.sin(2 * math.pi * i / n) * up2)) for i in range(n)]
    v, f = loft([ringpts(a), ringpts(b)])
    return make(name, v, f, mat, smooth=False)


main_z = 0.16 * tail_z
main_r, nose_r = 0.035 * S, 0.03 * S
track = spec.get('gearTrack', 0.3) / 2  # as the physics has it (contacts.ts)
for sx, tag in ((1, 'R'), (-1, 'L')):
    axle = (sx * track, gear_y + main_r, main_z)
    wheel(f'wheel_{tag}', axle, main_r, 0.022 * S)
    rod(f'gear_{tag}', (sx * 0.03 * S, -H / 2 + 0.01 * S, main_z), (sx * (track - 0.015 * S), axle[1], main_z), 0.003 * S, M['metal'])
nose_z_wheel = 0.6 * (L / 2)
nose_axle = (0, gear_y + nose_r, nose_z_wheel)
wheel('nosewheel', nose_axle, nose_r, 0.018 * S)
# The nose leg comes straight down from the fuselage, a little ahead of the wheel (trail).
fork = (0, nose_axle[1] + 0.012 * S, nose_z_wheel + 0.015 * S)
rod('nosegear', (0, -H / 2 * 0.8, nose_z_wheel + 0.025 * S), fork, 0.004 * S, M['metal'])
for sx, tag in ((1, 'R'), (-1, 'L')):
    rod(f'nosefork_{tag}', fork, (sx * 0.012 * S, nose_axle[1], nose_z_wheel), 0.0025 * S, M['metal'])

# Wing struts (look.struts): from the fuselage's lower side up to the wing, near mid-span.
if look.get('struts'):
    for sx, tag in ((1, 'R'), (-1, 'L')):
        z = w_lead_z - 0.3 * w_chord
        top = along_wing(sx, w_half * 0.45)
        rod(f'strut_{tag}', (sx * W * 0.45, -H / 2 * 0.55, z), (top[0], top[1] - 0.04 * w_chord, z), 0.005 * S, M['wing'])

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
    scene.collection.objects.link(cam)
    scene.camera = cam
    k = wing['span'] / 1.4  # the views were set for the Cadet's 1.4 m span
    target = B((0, 0, -0.05 * k))
    for name, at in (('front', (1.3, 0.7, 1.6)), ('side', (2.6, 0.15, 0)), ('rear', (-1.2, 0.9, -1.8)), ('top', (0.01, 2.7, -0.05))):
        cam.location = B(tuple(v * k for v in at))
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEWS, f'{detail}-{name}.png')
        bpy.ops.render.render(write_still=True)
    print('PREVIEWS', PREVIEWS)
