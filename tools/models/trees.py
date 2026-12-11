# Tree models with levels of detail (docs/TREES.md, Step 3), one species per run. Run
# through trees.ts:
#
#   blender --background --factory-startup --python trees.py -- <species> <out_dir> [previews_dir]
#
# Writes to out_dir:
#   <species>.glb            meshes <species>_lod0 (trunk, limbs, folded leaf cards) and
#                            <species>_lod1 (trunk, a few large cards); no materials
#   <species>-atlas.png      their texture: leaf clumps (neutral, tinted per tree in the game)
#                            left of BARK_U, bark right of it
#   <species>-impostor.png   LOD0 seen from GRID x GRID directions above the horizon
#                            (hemi-octahedral), straight colour, alpha = cover
#   <species>-impostor-normal.png  the same views: rg = normal x, y in the view (0.5 = 0),
#                            b = leaves (1) or wood (0), alpha = cover
#   <species>.json           what the game needs to draw the impostor
#
# Model units: a tree 1 m tall, its foot at the origin. The game scales it per tree.
# The game's axes (x right, y up, z forward) are Blender's (-x, z, -y) once the glTF
# importer has mirrored them for its left-handed scene: the impostor views use that.
import bpy, bmesh, json, math, os, random, sys, tempfile
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
SPECIES, OUT = args[0], args[1]
PREVIEWS = args[2] if len(args) > 2 else None

ATLAS = 512          # atlas side, px
BARK_U = 0.875       # u from here on is bark
GRID = 8             # impostor views per side
CELL = 128           # px per impostor view

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def game_to_blender(v):
    """A direction in the game's axes to Blender's (see the header)."""
    return Vector((-v[0], -v[2], v[1]))


# ---- the atlas ---------------------------------------------------------------------------

def leaf_cell(rng, w, h):
    """A clump of lobed leaves, RGBA float, rows bottom-up. Neutral: light grey-green."""
    img = np.zeros((h, w, 4), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2, h / 2
    for _ in range(110):
        # Leaves crowd the clump's middle and thin out to its rim, never past the cell's edge.
        size = rng.uniform(0.14, 0.2) * min(w, h)
        a, r = rng.uniform(0, 2 * math.pi), (min(w, h) / 2 - size - 2) * math.sqrt(rng.uniform(0, 1))
        x0, y0 = cx + r * math.cos(a), cy + r * math.sin(a)
        turn = rng.uniform(0, 2 * math.pi)
        ca, sa = math.cos(turn), math.sin(turn)
        lo_x, hi_x = int(max(0, x0 - size)), int(min(w, x0 + size + 1))
        lo_y, hi_y = int(max(0, y0 - size)), int(min(h, y0 + size + 1))
        if lo_x >= hi_x or lo_y >= hi_y:
            continue
        dx, dy = xx[lo_y:hi_y, lo_x:hi_x] - x0, yy[lo_y:hi_y, lo_x:hi_x] - y0
        u = (dx * ca + dy * sa) / size + 0.5          # along the leaf, 0 at the stem
        v = (-dx * sa + dy * ca) / size               # across it
        # An oak leaf: widest past its middle, with rounded lobes.
        half = 0.2 * np.clip(np.sin(np.pi * np.clip(u, 0, 1)), 0, 1) ** 0.7 * (1 + 0.35 * np.sin(u * np.pi * 9))
        inside = (u > 0) & (u < 1) & (np.abs(v) < half)
        if not inside.any():
            continue
        bright = rng.uniform(0.86, 1.0)
        tone = np.array([rng.uniform(0.9, 1.0), 1.0, rng.uniform(0.78, 0.9)], np.float32) * bright
        shade = 1 - 0.15 * (np.abs(v) / np.maximum(half, 1e-3)) ** 2   # darker at the edges
        shade = np.where(np.abs(v) < 0.012, 0.85, shade)                # the midrib
        block = img[lo_y:hi_y, lo_x:hi_x]
        for k in range(3):
            block[..., k] = np.where(inside, tone[k] * shade, block[..., k])
        block[..., 3] = np.where(inside, 1.0, block[..., 3])
    return img


def bark_strip(rng, w, h):
    """Oak bark: grey-brown with dark vertical furrows; tiles vertically."""
    x = np.arange(w, dtype=np.float32)[None, :]
    y = np.arange(h, dtype=np.float32)[:, None]
    furrows = np.zeros((h, w), np.float32)
    for _ in range(7):
        x0, wobble, phase = rng.uniform(0, w), rng.uniform(1, 3), rng.uniform(0, 6.3)
        centre = x0 + wobble * np.sin(y / h * 2 * math.pi * rng.choice([1, 2]) + phase)
        furrows = np.maximum(furrows, np.clip(1 - np.abs(x - centre) / 2.5, 0, 1))
    grain = 0.9 + 0.1 * np.sin(y / h * 2 * math.pi * 16 + x * 0.7)
    base = np.array([0.36, 0.31, 0.26], np.float32)
    img = np.ones((h, w, 4), np.float32)
    for k in range(3):
        img[..., k] = base[k] * grain * (1 - 0.55 * furrows)
    return img


def dilate(img, steps):
    """Spreads colour into uncovered pixels, so filtering at the edges does not pull in black."""
    rgb, cover = img[..., :3].copy(), img[..., 3] > 0.5
    known = cover.copy()
    for _ in range(steps):
        total = np.zeros_like(rgb)
        count = np.zeros(known.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            shifted = np.roll(np.roll(known, dy, 0), dx, 1)
            total += np.roll(np.roll(rgb * known[..., None], dy, 0), dx, 1)
            count += shifted
        grow = (~known) & (count > 0)
        rgb[grow] = total[grow] / count[grow][:, None]
        known |= grow
    img[..., :3] = rgb
    return img


def save_png(pixels, path, data=False):
    h, w = pixels.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    if data:
        image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.clip(pixels, 0, 1).astype(np.float32).ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    return image


rng = random.Random(f'{SPECIES}-atlas')
atlas = np.zeros((ATLAS, ATLAS, 4), np.float32)
leaf_w, leaf_h = int(ATLAS * BARK_U) // 2, ATLAS // 2
for row in range(2):
    for col in range(2):
        atlas[row * leaf_h:(row + 1) * leaf_h, col * leaf_w:(col + 1) * leaf_w] = leaf_cell(rng, leaf_w, leaf_h)
atlas = dilate(atlas, 12)
atlas[:, 2 * leaf_w:] = bark_strip(rng, ATLAS - 2 * leaf_w, ATLAS)
atlas_path = os.path.join(OUT, f'{SPECIES}-atlas.png')
atlas_image = save_png(atlas, atlas_path)

# The UV rectangle of each leaf clump, inset so mipmaps do not reach the next one.
INSET = 0.01
CLUMPS = [(col * BARK_U / 2 + INSET, row * 0.5 + INSET, (col + 1) * BARK_U / 2 - INSET, (row + 1) * 0.5 - INSET)
          for row in range(2) for col in range(2)]
BARK = (BARK_U + 0.01, 0.99)    # u range of the bark, inset


# ---- the shape -----------------------------------------------------------------------------
# An oak: a short stout trunk forking at a third of its height into a few spreading limbs,
# a broad rounded crown. Blender axes (z up), a tree 1 m tall.

FORK = 0.3
CROWN_CENTRE = Vector((0, 0, 0.66))
CROWN = Vector((0.42, 0.42, 0.32))     # crown radii: from 0.34 to the top, 0.84 wide


class Builder:
    def __init__(self):
        self.verts, self.normals, self.faces, self.uvs = [], [], [], []

    def vert(self, p, n):
        self.verts.append(Vector(p))
        self.normals.append(Vector(n).normalized())
        return len(self.verts) - 1

    def face(self, idx, uv):
        self.faces.append(idx)
        self.uvs.append(uv)

    def tube(self, path, sides):
        """A tapered tube along path [(point, radius)], bark UVs repeating along it."""
        rings, length = [], 0.0
        for k, (p, r) in enumerate(path):
            ahead = (path[min(k + 1, len(path) - 1)][0] - path[max(k - 1, 0)][0]).normalized()
            side = ahead.orthogonal().normalized()
            up = ahead.cross(side)
            if k:
                length += (p - path[k - 1][0]).length
            ring = []
            for s in range(sides + 1):    # the seam doubled, for its UVs
                a = 2 * math.pi * s / sides
                out = side * math.cos(a) + up * math.sin(a)
                ring.append((self.vert(p + out * r, out), BARK[0] + (BARK[1] - BARK[0]) * s / sides, length * 6))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for s in range(sides):
                quad = [a[s], a[s + 1], b[s + 1], b[s]]
                self.face([q[0] for q in quad], [(q[1], q[2]) for q in quad])

    def card(self, centre, out, size, clump, fold=0.5, turn=0.0):
        """A leaf clump on two quads folded along a spine, facing out: 4 triangles. Its
        normals all point out of the crown, so it is lit as part of a round mass."""
        spine = out.orthogonal().normalized()
        spine.rotate(Matrix.Rotation(turn, 3, out))
        across = out.cross(spine).normalized()
        half = size / 2
        wing = across * math.cos(fold) * half - out * math.sin(fold) * half
        wing2 = -across * math.cos(fold) * half - out * math.sin(fold) * half
        u0, v0, u1, v1 = clump
        um = (u0 + u1) / 2
        def normal(p):
            return Vector(((p.x - CROWN_CENTRE.x) / CROWN.x ** 2, (p.y - CROWN_CENTRE.y) / CROWN.y ** 2,
                           (p.z - CROWN_CENTRE.z) / CROWN.z ** 2))
        pts = [centre - spine * half, centre + spine * half]
        s0, s1 = (self.vert(p, normal(p)) for p in pts)
        l0, l1 = (self.vert(p + wing, normal(p + wing)) for p in pts)
        r0, r1 = (self.vert(p + wing2, normal(p + wing2)) for p in pts)
        self.face([s0, s1, l1, l0], [(um, v0), (um, v1), (u0, v1), (u0, v0)])
        self.face([s0, r0, r1, s1], [(um, v0), (u1, v0), (u1, v1), (um, v1)])

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        layer = mesh.uv_layers.new(name='UVMap')
        k = 0
        for poly, uv in zip(mesh.polygons, self.uvs):
            for li, coord in zip(poly.loop_indices, uv):
                layer.data[li].uv = coord
                k += 1
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in self.normals])
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        return obj


def on_crown(rng, scale):
    """A point on the crown's ellipsoid scaled by scale, never below the fork's height."""
    while True:
        d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
        if d.length < 1e-6:
            continue
        d.normalize()
        p = CROWN_CENTRE + Vector((d.x * CROWN.x, d.y * CROWN.y, d.z * CROWN.z)) * scale
        if p.z > FORK + 0.05:
            return p


def out_of_crown(p):
    n = Vector(((p.x - CROWN_CENTRE.x) / CROWN.x ** 2, (p.y - CROWN_CENTRE.y) / CROWN.y ** 2,
                (p.z - CROWN_CENTRE.z) / CROWN.z ** 2))
    return n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))


def limbs(rng, count, sides, sub):
    """Trunk and limbs (tubes), and the tips leaves gather round."""
    build = Builder()
    build.tube([(Vector((0, 0, -0.02)), 0.036), (Vector((0, 0, FORK * 0.5)), 0.03), (Vector((0, 0, FORK + 0.02)), 0.027)], sides)
    tips = []
    for k in range(count):
        a = 2 * math.pi * (k + rng.uniform(-0.25, 0.25)) / count
        rise = rng.uniform(0.35, 0.75)          # from level to upright
        start = Vector((0, 0, FORK - 0.01))
        end = CROWN_CENTRE + Vector((math.cos(a) * CROWN.x * 0.8 * math.cos(rise), math.sin(a) * CROWN.y * 0.8 * math.cos(rise),
                                     CROWN.z * 0.8 * math.sin(rise) - 0.05))
        mid = start.lerp(end, 0.5) + Vector((0, 0, 0.05))
        build.tube([(start, 0.017), (mid, 0.011), (end, 0.005)], max(3, sides - 2))
        tips.append(end)
        for _ in range(sub):
            twig = on_crown(rng, 0.85)
            twig = mid.lerp(end, 0.4) + (twig - mid).normalized() * 0.16
            build.tube([(mid.lerp(end, 0.4), 0.006), (twig, 0.002)], 3)
            tips.append(twig)
    return build, tips


def leaves(build, rng, tips, count, size, fold, at_tips=0.65, shell=(0.8, 1.0)):
    for _ in range(count):
        if rng.random() < at_tips:   # lumps of leaves round the branch tips
            tip = rng.choice(tips)
            p = tip + Vector((rng.gauss(0, 0.09), rng.gauss(0, 0.09), rng.gauss(0, 0.06)))
        else:
            p = on_crown(rng, rng.uniform(*shell))
        build.card(p, out_of_crown(p), size * rng.uniform(0.85, 1.15), rng.choice(CLUMPS), fold, rng.uniform(0, 2 * math.pi))


rng = random.Random(f'{SPECIES}-lod0')
build, tips = limbs(rng, 5, 6, 2)
leaves(build, rng, tips, 260, 0.15, 0.5)
leaves(build, rng, tips, 40, 0.15, 0.5, 0, (0.55, 0.8))   # inside: no hole through the crown
lod0 = build.mesh(f'{SPECIES}_lod0')

rng = random.Random(f'{SPECIES}-lod1')
build, tips = limbs(rng, 4, 4, 0)
leaves(build, rng, tips, 44, 0.3, 0.35, 0.3, (0.72, 0.92))
lod1 = build.mesh(f'{SPECIES}_lod1')

for obj in (lod0, lod1):
    print(f'{obj.name}: {len(obj.data.polygons) * 2} triangles')


# ---- export -------------------------------------------------------------------------------

bpy.ops.object.select_all(action='DESELECT')
for obj in (lod0, lod1):
    obj.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT, f'{SPECIES}.glb'), export_format='GLB', use_selection=True,
    export_normals=True, export_texcoords=True, export_materials='NONE', export_yup=True,
)


# ---- the impostor: LOD0 from GRID x GRID directions ------------------------------------------

def bake_material(name, normal_pass):
    """Emission only, so the render is the colour (or the normal) as it is, cut out by alpha."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = atlas_image
    emit = nodes.new('ShaderNodeEmission')
    if normal_pass:
        geo = nodes.new('ShaderNodeNewGeometry')
        to_view = nodes.new('ShaderNodeVectorTransform')
        to_view.vector_type, to_view.convert_from, to_view.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
        links.new(geo.outputs['Normal'], to_view.inputs['Vector'])
        sep = nodes.new('ShaderNodeSeparateXYZ')
        links.new(to_view.outputs['Vector'], sep.inputs['Vector'])
        coords = nodes.new('ShaderNodeTexCoord')
        uv = nodes.new('ShaderNodeSeparateXYZ')
        links.new(coords.outputs['UV'], uv.inputs['Vector'])
        leaf = nodes.new('ShaderNodeMath')
        leaf.operation = 'LESS_THAN'
        leaf.inputs[1].default_value = BARK_U
        links.new(uv.outputs['X'], leaf.inputs[0])
        combine = nodes.new('ShaderNodeCombineXYZ')
        for axis in ('X', 'Y'):
            half = nodes.new('ShaderNodeMath')
            half.operation = 'MULTIPLY_ADD'
            half.inputs[1].default_value = 0.5
            half.inputs[2].default_value = 0.5
            links.new(sep.outputs[axis], half.inputs[0])
            links.new(half.outputs[0], combine.inputs[axis])
        links.new(leaf.outputs[0], combine.inputs['Z'])
        links.new(combine.outputs['Vector'], emit.inputs['Color'])
    else:
        links.new(tex.outputs['Color'], emit.inputs['Color'])
    clear = nodes.new('ShaderNodeBsdfTransparent')
    cut = nodes.new('ShaderNodeMath')
    cut.operation = 'GREATER_THAN'
    cut.inputs[1].default_value = 0.5
    links.new(tex.outputs['Alpha'], cut.inputs[0])
    mix = nodes.new('ShaderNodeMixShader')
    links.new(cut.outputs[0], mix.inputs['Fac'])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(emit.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs['Surface'])
    return m


lod1.hide_render = True
corners = [lod0.matrix_world @ v.co for v in lod0.data.vertices]
lo = Vector([min(c[k] for c in corners) for k in range(3)])
hi = Vector([max(c[k] for c in corners) for k in range(3)])
centre = (lo + hi) / 2
radius = max((c - centre).length for c in corners) * 1.02

cam_data = bpy.data.cameras.new('bake')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = 2 * radius
cam_data.clip_start, cam_data.clip_end = 0.01, 20
cam = bpy.data.objects.new('bake', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 0
scene.cycles.transparent_max_bounces = 64
scene.cycles.filter_width = 0.8
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = CELL
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.color_depth = '8'
scene.view_settings.look = 'None'
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.world = bpy.data.worlds.new('none')


def view_direction(i, j):
    """The view of cell (i, j), from the tree towards the camera, in the game's axes."""
    a = Vector((i / (GRID - 1), j / (GRID - 1))) * 2 - Vector((1, 1))
    px, pz = (a.x + a.y) / 2, (a.x - a.y) / 2
    return Vector((px, 1 - abs(px) - abs(pz), pz)).normalized()


def aim(d_game):
    """Camera on the view's direction, its up the world's up as seen along it (as the game does)."""
    d = game_to_blender(d_game)
    up = Vector((0, 0, 1)) - d * d.z
    up = up.normalized() if up.length > 1e-3 else game_to_blender((0, 0, 1))
    right = up.cross(d)
    cam.matrix_world = Matrix((
        (right.x, up.x, d.x, centre.x + d.x * 5),
        (right.y, up.y, d.y, centre.y + d.y * 5),
        (right.z, up.z, d.z, centre.z + d.z * 5),
        (0, 0, 0, 1),
    ))


temp = tempfile.mkdtemp(prefix='f-light-trees-')
sheets = {}
for name, normal_pass, view in (('impostor', False, 'Standard'), ('impostor-normal', True, 'Raw')):
    lod0.data.materials.clear()
    lod0.data.materials.append(bake_material(name, normal_pass))
    scene.view_settings.view_transform = view
    sheet = np.zeros((GRID * CELL, GRID * CELL, 4), np.float32)
    for j in range(GRID):
        for i in range(GRID):
            aim(view_direction(i, j))
            path = os.path.join(temp, f'{name}-{i}-{j}.png')
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            shot = bpy.data.images.load(path)
            shot.colorspace_settings.name = 'Non-Color'   # the bytes as they are
            pixels = np.empty(CELL * CELL * 4, np.float32)
            shot.pixels.foreach_get(pixels)
            sheet[j * CELL:(j + 1) * CELL, i * CELL:(i + 1) * CELL] = pixels.reshape(CELL, CELL, 4)
            bpy.data.images.remove(shot)
    sheets[name] = dilate(sheet, 6)
    save_png(sheets[name], os.path.join(OUT, f'{SPECIES}-{name}.png'), data=normal_pass)

# Centre and radius in the game's axes, for a tree 1 m tall.
info = {
    'grid': GRID,
    'centre': [-centre.x, centre.z, -centre.y],
    'radius': radius,
    'barkU': BARK_U,
    'triangles': {'lod0': len(lod0.data.polygons) * 2, 'lod1': len(lod1.data.polygons) * 2, 'impostor': 2},
}
json.dump(info, open(os.path.join(OUT, f'{SPECIES}.json'), 'w'), indent=2)


# ---- previews (optional): the levels side by side, lit -------------------------------------

if PREVIEWS:
    os.makedirs(PREVIEWS, exist_ok=True)
    lit = bpy.data.materials.new('lit')
    lit.use_nodes = True
    nodes, links = lit.node_tree.nodes, lit.node_tree.links
    bsdf = nodes['Principled BSDF']
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = atlas_image
    tint = nodes.new('ShaderNodeMix')
    tint.data_type = 'RGBA'
    tint.blend_type = 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1
    tint.inputs['B'].default_value = (0.35, 0.5, 0.2, 1)
    links.new(tex.outputs['Color'], tint.inputs['A'])
    links.new(tint.outputs['Result'], bsdf.inputs['Base Color'])
    links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    for obj in (lod0, lod1):
        obj.data.materials.clear()
        obj.data.materials.append(lit)
        obj.hide_render = False
    lod1.location.x = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    scene.collection.objects.link(sun)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.6, 0.75, 1)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.max_bounces = 4
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 1024, 512
    scene.render.film_transparent = False
    cam_data.ortho_scale = 2.1
    cam.matrix_world = Matrix.Translation((0.5, -5, 0.5)) @ Matrix.Rotation(math.radians(90), 4, 'X')
    scene.render.filepath = os.path.join(PREVIEWS, f'{SPECIES}-levels.png')
    bpy.ops.render.render(write_still=True)

print(f"TREES {SPECIES}: lod0 {info['triangles']['lod0']} tris, lod1 {info['triangles']['lod1']} tris, "
      f"impostor {GRID}x{GRID} views of {CELL} px")
