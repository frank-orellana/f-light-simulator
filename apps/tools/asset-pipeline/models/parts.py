# Shared by the quad scripts (quad.py, racer.py): their arguments, axes, materials, mesh
# pieces, export and previews. Run through build.ts:
#
#   blender --background --factory-startup --python <script>.py -- spec.json out.glb [previews_dir]
#
# Metres, in the sim's body axes (x right, y up, z forward, origin at the centre of gravity),
# converted to Blender's.
import bpy, bmesh, json, math, os, sys
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
data = json.load(open(args[0]))
OUT, PREVIEWS = args[1], (args[2] if len(args) > 2 else None)
spec, look, detail = data['spec'], data['look'], data['detail']
HIGH = detail == 'high'
ROUND = 48 if HIGH else 20      # segments round a duct
SMALL = 16 if HIGH else 8       # round a motor, hub, lens or tube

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


def export():
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
                              export_cameras=False, export_lights=False)
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
    print(f'MODEL {OUT} objects={len(bpy.data.objects)} triangles={tris} bytes={os.path.getsize(OUT)}')


def previews(target, views):
    """Renders the model from each (name, camera position) to PREVIEWS, if asked; sim axes."""
    if not PREVIEWS:
        return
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
    target = B(target)
    for name, at in views:
        cam.location = B(at)
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEWS, f'{detail}-{name}.png')
        bpy.ops.render.render(write_still=True)
    print('PREVIEWS', PREVIEWS)
