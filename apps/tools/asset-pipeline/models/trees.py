# The game's trees (docs/TREES.md), five kinds, each a tree 1 m tall with its foot at the
# origin (the game scales it per tree). Run through trees.ts (pnpm trees):
#
#   blender --background --factory-startup --python trees.py -- <out_dir>
#
# Writes to out_dir:
#   trees.glb            per kind, trunk_<kind> (trunk and limbs, bark UVs in the atlas's
#                        bark strip) and clusters_<kind> (leaf clusters: quads whose corners
#                        the game gathers at their centre and spreads facing the camera; UV2
#                        holds each corner's offset); vertex colours: occlusion; no materials
#   billboards.png       per kind, the whole tree from 6 sides every 30 deg (crossed
#                        billboards), 256 px a view: a row of colour (leaves untinted), above it
#                        a row of leaf cover (white leaves, black wood); kinds bottom up
#   crowns.png           the same of the leaves alone, colour only: the core of near trees
#   impostor.png         per kind (left to right), GRID x GRID views above the horizon
#                        (hemi-octahedral), straight colour, alpha = cover
#   impostor-normal.png  the same views: rg = normal x, y in the view, b = leaves (1) or wood
#   sprigs.png           4 sprigs, the leaf clusters' pictures (untinted)
#   bark.jpg, bark-normal.jpg   the trunks' bark (apps/tools/asset-pipeline/models/textures)
#   trees.json           what the game needs to draw them
#   solids.json          what of each kind is solid, for the physics (trees.ts puts it in
#                        packages/core/src/data): the trunk and thick limbs, and a ball per
#                        leaf cluster, as big as its picture looks full
#
# Leaves and bark are photos (CC0, apps/tools/asset-pipeline/models/textures). The game's axes (x right, y up,
# z forward) are Blender's (-x, z, -y) once the glTF importer has mirrored them.
import bpy, bmesh, json, math, os, random, sys
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]

BARK_U = 0.875
INSET = 0.01
CLUMPS = [(col * BARK_U / 2 + INSET, row * 0.5 + INSET, (col + 1) * BARK_U / 2 - INSET, (row + 1) * 0.5 - INSET)
          for row in range(2) for col in range(2)]
BARK = (BARK_U + 0.01, 0.99)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


class Crown:
    """The crown: an ellipsoid, or a cone (spruce). The leaves' normals point out of it and its
    depth gives occlusion."""
    def __init__(self, centre, radii, cone=False):
        self.centre, self.radii, self.cone = Vector(centre), Vector(radii), cone

    def local(self, p):
        d = p - self.centre
        return Vector((d.x / self.radii.x, d.y / self.radii.y, d.z / self.radii.z))

    def height(self, p):
        """0 at the crown's bottom, 1 at its top."""
        return clamp((p.z - (self.centre.z - self.radii.z)) / (2 * self.radii.z), 0, 1)

    def normal(self, p):
        if self.cone:
            out = Vector((p.x - self.centre.x, p.y - self.centre.y, 0))
            n = (out.normalized() if out.length > 1e-6 else Vector((0, 0, 0))) + Vector((0, 0, 0.45))
            return n.normalized()
        q = self.local(p)
        n = Vector((q.x / self.radii.x, q.y / self.radii.y, q.z / self.radii.z))
        return n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))

    def occlusion(self, p):
        """1 open, lower shaded: by depth in the crown, darker low in it and under it."""
        if self.cone:
            q = self.local(p)
            depth = min(1.0, math.hypot(q.x, q.y) / max(1 - self.height(p), 0.15))
        else:
            depth = min(1.0, self.local(p).length)
        bottom = self.centre.z - self.radii.z
        if p.z < bottom:   # under the crown: the trunk in its shade
            return 0.55 + 0.15 * clamp(1 - p.z / max(bottom, 1e-3), 0, 1)
        up = self.height(p)
        return clamp((0.5 + 0.5 * depth ** 1.5) * (0.8 + 0.2 * up), 0.4, 1.0)

    def _cone(self, rng, lo, hi, floor):
        bottom = self.centre.z - self.radii.z
        while True:
            t = rng.random() ** 1.3   # more of it low, where the cone is wide
            z = bottom + t * 2 * self.radii.z
            if z <= floor:
                continue
            a, r = rng.uniform(0, 2 * math.pi), (1 - t) * rng.uniform(lo, hi)
            return Vector((self.centre.x + math.cos(a) * r * self.radii.x, self.centre.y + math.sin(a) * r * self.radii.y, z))

    def point(self, rng, scale_lo, scale_hi, floor):
        if self.cone:
            return self._cone(rng, scale_lo, scale_hi, floor)
        while True:
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
            if d.length < 1e-6:
                continue
            d.normalize()
            s = rng.uniform(scale_lo, scale_hi)
            p = self.centre + Vector((d.x * self.radii.x, d.y * self.radii.y, d.z * self.radii.z)) * s
            if p.z > floor:
                return p

    def inside(self, rng, floor):
        """A point anywhere in the crown, evenly spread."""
        if self.cone:
            return self._cone(rng, 0.0, 1.0, floor)
        while True:
            q = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
            if q.length <= 1:
                p = self.centre + Vector((q.x * self.radii.x, q.y * self.radii.y, q.z * self.radii.z))
                if p.z > floor:
                    return p


class Builder:
    def __init__(self, crown):
        self.crown = crown
        self.verts, self.normals, self.colours, self.faces, self.uvs, self.uvs2 = [], [], [], [], [], []
        self.tubes, self.clusters = [], []   # what is solid: paths, and (centre, half size, sprig)

    def vert(self, p, n, ao):
        self.verts.append(Vector(p))
        self.normals.append(Vector(n).normalized())
        self.colours.append(ao)
        return len(self.verts) - 1

    def face(self, idx, uv, uv2=None):
        self.faces.append(idx)
        self.uvs.append(uv)
        self.uvs2.append(uv2 or [(0, 0)] * len(idx))

    def tube(self, path, sides):
        """A tapered tube along path [(point, radius)], bark UVs repeating along it."""
        if len(path) < 2:
            return
        self.tubes.append(path)
        rings, length = [], 0.0
        side_prev = None
        for k, (p, r) in enumerate(path):
            ahead = (path[min(k + 1, len(path) - 1)][0] - path[max(k - 1, 0)][0])
            ahead = ahead.normalized() if ahead.length > 1e-9 else Vector((0, 0, 1))
            # Carry the ring's orientation along, so a bending tube does not twist.
            side = (side_prev - ahead * side_prev.dot(ahead)) if side_prev else ahead.orthogonal()
            side = side.normalized() if side.length > 1e-6 else ahead.orthogonal().normalized()
            side_prev = side
            up = ahead.cross(side)
            if k:
                length += (p - path[k - 1][0]).length
            ring = []
            ao = self.crown.occlusion(p)
            for s in range(sides + 1):
                a = 2 * math.pi * s / sides
                out = side * math.cos(a) + up * math.sin(a)
                ring.append((self.vert(p + out * r, out, ao), BARK[0] + (BARK[1] - BARK[0]) * s / sides, length * 6))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for s in range(sides):
                quad = [a[s], a[s + 1], b[s + 1], b[s]]
                self.face([q[0] for q in quad], [(q[1], q[2]) for q in quad])

    def card(self, rng, centre, size, out=None, fold=0.5):
        """A leaf clump on two quads folded along a spine: 4 triangles, normals out of the crown."""
        out = (out or self.crown.normal(centre)).normalized()
        spine = out.orthogonal().normalized()
        spine.rotate(Matrix.Rotation(rng.uniform(0, 2 * math.pi), 3, out))
        across = out.cross(spine).normalized()
        half = size / 2
        wing = across * math.cos(fold) * half - out * math.sin(fold) * half
        wing2 = -across * math.cos(fold) * half - out * math.sin(fold) * half
        u0, v0, u1, v1 = rng.choice(CLUMPS)
        um = (u0 + u1) / 2
        def v(p):
            return self.vert(p, self.crown.normal(p), self.crown.occlusion(p))
        ends = [centre - spine * half, centre + spine * half]
        s0, s1 = (v(p) for p in ends)
        l0, l1 = (v(p + wing) for p in ends)
        r0, r1 = (v(p + wing2) for p in ends)
        self.face([s0, s1, l1, l0], [(um, v0), (um, v1), (u0, v1), (u0, v0)])
        self.face([s0, r0, r1, s1], [(um, v0), (u1, v0), (u1, v1), (um, v1)])

    def blob(self, rng, centre, radius, uv, lump=0.07, spherize=0.65):
        """A solid clump of leaves: a lumpy icosphere, its normals bent out of the crown."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        index = {}
        for bv in bm.verts:
            d = bv.co.normalized()
            p = centre + d * radius * (1 + rng.uniform(-lump, lump))
            n = (d * (1 - spherize) + self.crown.normal(p) * spherize).normalized()
            index[bv.index] = self.vert(p, n, self.crown.occlusion(p))
        for f in bm.faces:
            self.face([index[v.index] for v in f.verts], [uv] * len(f.verts))
        bm.free()

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        layer = mesh.uv_layers.new(name='UVMap')
        for poly, uv in zip(mesh.polygons, self.uvs):
            for li, coord in zip(poly.loop_indices, uv):
                layer.data[li].uv = coord
        if any(any(c != (0, 0) for c in f) for f in self.uvs2):
            corner = mesh.uv_layers.new(name='Corner')
            for poly, uv in zip(mesh.polygons, self.uvs2):
                for li, coord in zip(poly.loop_indices, uv):
                    corner.data[li].uv = coord
            mesh.uv_layers.active = layer
        colours = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, ao in enumerate(self.colours):
            colours.data[i].color = (ao, ao, ao, 1.0)
        mesh.color_attributes.active_color = colours
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in self.normals])
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        return obj


# The kinds of tree, a tree 1 m tall each, its crown an ellipsoid or a cone (field.ts picks
# one per tree, by its species).
KINDS = [
    dict(id='round', centre=(0, 0, 0.66), radii=(0.42, 0.42, 0.32), fork=0.3, limbs=5, sub=2,
         trunk=0.034, leaf=0.15, cards=300),
    dict(id='tall', centre=(0, 0, 0.6), radii=(0.21, 0.21, 0.4), fork=0.2, limbs=4, sub=2,
         trunk=0.03, leaf=0.14, cards=260),
    dict(id='spread', centre=(0, 0, 0.62), radii=(0.5, 0.5, 0.2), fork=0.35, limbs=6, sub=2,
         trunk=0.04, leaf=0.16, cards=300),
    dict(id='spruce', centre=(0, 0, 0.5), radii=(0.26, 0.26, 0.5), cone=True, fork=0.0, limbs=0, sub=0,
         trunk=0.02, leaf=0.12, cards=320),
    dict(id='bush', centre=(0, 0, 0.3), radii=(0.42, 0.42, 0.28), fork=0.03, limbs=7, sub=1,
         trunk=0.015, leaf=0.12, cards=240),
]


def crown_of(v):
    return Crown(v['centre'], v['radii'], v.get('cone', False))


def floor_of(v):
    return v['centre'][2] - v['radii'][2] + 0.04   # no leaves below this



def skeleton(build, rng, v):
    """Trunk and limbs of a kind of tree; returns where its twigs end, for leaves."""
    crown, fork, tr, sides = build.crown, v['fork'], v['trunk'], 6
    tips = []
    if crown.cone:   # a straight trunk, whorls of short drooping branches, shorter higher up
        top = crown.centre.z + crown.radii.z
        build.tube([(Vector((0, 0, -0.02)), tr), (Vector((0, 0, top * 0.5)), tr * 0.6), (Vector((0, 0, top)), 0.003)], 5)
        bottom, levels = crown.centre.z - crown.radii.z, 7
        for k in range(levels):
            t = 0.08 + 0.82 * k / (levels - 1)
            z = bottom + t * 2 * crown.radii.z
            for j in range(3):
                a = 2 * math.pi * (j / 3 + k * 0.37) + rng.uniform(-0.2, 0.2)
                reach = crown.radii.x * (1 - t) * 0.9
                start, end = Vector((0, 0, z)), Vector((math.cos(a) * reach, math.sin(a) * reach, z - 0.05 * (1 - t)))
                build.tube([(start, 0.006), (start.lerp(end, 0.5) + Vector((0, 0, 0.01)), 0.004), (end, 0.002)], 3)
                tips.append(end)
        return tips
    build.tube([(Vector((0, 0, -0.02)), tr), (Vector((0, 0, fork * 0.5)), tr * 0.88), (Vector((0, 0, fork + 0.02)), tr * 0.8)], sides)
    for k in range(v['limbs']):
        a = 2 * math.pi * (k + rng.uniform(-0.25, 0.25)) / v['limbs']
        rise = rng.uniform(0.35, 0.75)
        start = Vector((0, 0, fork - 0.01))
        end = crown.centre + Vector((math.cos(a) * crown.radii.x * 0.8 * math.cos(rise), math.sin(a) * crown.radii.y * 0.8 * math.cos(rise),
                                     crown.radii.z * 0.8 * math.sin(rise) - 0.05))
        mid = start.lerp(end, 0.5) + Vector((0, 0, 0.05))
        build.tube([(start, tr * 0.5), (mid, tr * 0.32), (end, tr * 0.15)], max(3, sides - 2))
        tips.append(end)
        for _ in range(v['sub']):
            twig = mid.lerp(end, 0.4) + (crown.point(rng, 0.85, 0.85, floor_of(v)) - mid).normalized() * 0.16
            build.tube([(mid.lerp(end, 0.4), tr * 0.18), (twig, 0.002)], 3)
            tips.append(twig)
    return tips


# ---- 1. leaf cards with occlusion: only rendered, into the billboards' views ---------------------

def cards(v, rng, tips):
    """Leaf cards round the skeleton's tips (skeleton() first, with the same rng)."""
    crown = crown_of(v)
    build = Builder(crown)
    for _ in range(v['cards']):
        if tips and rng.random() < 0.57:
            t = rng.choice(tips)
            p = t + Vector((rng.gauss(0, 0.09), rng.gauss(0, 0.09), rng.gauss(0, 0.06)))
        else:
            p = crown.point(rng, 0.55, 1.0, floor_of(v))
        build.card(rng, p, v['leaf'] * rng.uniform(0.85, 1.15))
    return build


# ---- 2. leaf clusters: small camera-facing sprites of a sprig, on the 3D branches ----------------

SPRIG = 0.32   # a sprig's picture covers this much, m (a tree 1 m tall)


def sprig(k):
    """A sprig: leaf cards in a ball, rendered to a sprite (untinted: the game tints it)."""
    rng = random.Random(f'sprig{k}')
    build = Builder(Crown((0, 0, 0), (0.12, 0.12, 0.12)))
    for _ in range(34):
        build.card(rng, build.crown.point(rng, 0.2, 1.0, -1), 0.1 * rng.uniform(0.8, 1.2))
    return build


def clusters(v, tips):
    """Leaf clusters: a quad per cluster, all four corners at its centre in the game (the
    vertex shader spreads them to face the camera); UV2 holds the corner's offset, m. The quad
    is built at its true size here only so it is not degenerate. Each shows one of 4 sprigs."""
    rng = random.Random('clusters_' + v['id'])
    crown = crown_of(v)
    build = Builder(crown)
    half = SPRIG / 2 * v['leaf'] / 0.15
    for _ in range(int(v['cards'] * 0.27)):
        if tips and rng.random() < 0.6:
            t = rng.choice(tips)
            c = t + Vector((rng.gauss(0, 0.07), rng.gauss(0, 0.07), rng.gauss(0, 0.05)))
        else:
            c = crown.point(rng, 0.5, 0.95, floor_of(v))
        cell = rng.randrange(4)
        build.clusters.append((c, half, cell))
        u0, v0 = (cell % 2) / 2, (cell // 2) / 2
        turn, n, ao = rng.uniform(0, 2 * math.pi), crown.normal(c), crown.occlusion(c)
        idx, uv, uv2 = [], [], []
        for cx, cy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            ox = (cx * math.cos(turn) - cy * math.sin(turn)) * half
            oy = (cx * math.sin(turn) + cy * math.cos(turn)) * half
            idx.append(build.vert(c + Vector((cx * half, 0, cy * half)), n, ao))
            uv.append((u0 + (cx + 1) / 4, v0 + (cy + 1) / 4))
            uv2.append((ox, 1 - oy))   # the glTF export flips v: 1 - v comes back as oy
        build.face(idx, uv, uv2)
    return build


os.makedirs(OUT, exist_ok=True)

# Per kind: the trunk and limbs, the leaf cards (only to render: the billboards and the
# impostor) and the leaf clusters.
parts, exported, triangles, solid = {}, [], {}, {}
for v in KINDS:
    rng = random.Random('cards_' + v['id'])
    trunk = Builder(crown_of(v))
    tips = skeleton(trunk, rng, v)
    leaves = cards(v, rng, tips)
    near = clusters(v, tips)
    t, l, c = trunk.mesh(f'trunk_{v["id"]}'), leaves.mesh(f'leaves_{v["id"]}'), near.mesh(f'clusters_{v["id"]}')
    solid[v['id']] = (trunk.tubes, near.clusters, max(p.z for p in trunk.verts + near.verts))
    for o in (t, l, c):
        o.hide_render = True
    exported += [t, c]
    triangles[v['id']] = {name: sum(len(p.vertices) - 2 for p in o.data.polygons) for name, o in (('trunk', t), ('clusters', c))}
    parts[v['id']] = (t, l)

bpy.ops.object.select_all(action='DESELECT')
for o in exported:
    o.select_set(True)
options = dict(filepath=os.path.join(OUT, 'trees.glb'), export_format='GLB', use_selection=True,
               export_normals=True, export_texcoords=True, export_materials='NONE', export_yup=True)
try:
    bpy.ops.export_scene.gltf(**options, export_vertex_color='ACTIVE')
except TypeError:
    bpy.ops.export_scene.gltf(**options, export_colors=True)


# ---- the photo atlas: real oak leaves composited into clumps, real bark in the strip ------------

TEXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'textures')


def pixels(name):
    """A source image's pixels (rows bottom up), as stored: sRGB values 0..1."""
    image = bpy.data.images.load(os.path.join(TEXTURES, name))
    w, h = image.size
    px = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    return px.reshape(h, w, 4)


def photo_atlas(size=1024):
    """The atlas trees.py makes, from photos: 2 x 2 leaf clumps left of BARK_U, bark right of it.
    The leaves' colour is neutralised (divided by its mean) so the game's tint colours them."""
    colour, opacity = pixels('LeafSet016_Color.jpg')[..., :3], pixels('LeafSet016_Opacity.jpg')[..., 0]
    h, w = opacity.shape
    leaves = []
    for row in range(2):   # the sheet: six leaves, 3 by 2
        for col in range(3):
            a = opacity[row * h // 2:(row + 1) * h // 2, col * w // 3:(col + 1) * w // 3]
            c = colour[row * h // 2:(row + 1) * h // 2, col * w // 3:(col + 1) * w // 3]
            ys, xs = np.nonzero(a > 0.5)
            y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
            leaves.append((c[y0:y1, x0:x1], a[y0:y1, x0:x1]))
    mean = np.concatenate([c[a > 0.5] for c, a in leaves]).mean(axis=0)
    neutral = 0.85
    rgb = np.ones((size, size, 3), np.float32) * neutral   # under the cut-out too: no dark fringes
    alpha = np.zeros((size, size), np.float32)
    rng = random.Random('photo-atlas')
    cw, ch = int(size * BARK_U / 2), size // 2
    for cell in range(4):
        x0, y0 = (cell % 2) * cw, (cell // 2) * ch
        for k in range(11):   # back leaves first, darker; front ones bright
            leaf_rgb, leaf_a = rng.choice(leaves)
            r = rng.uniform(0.05, 0.3) * min(cw, ch)
            t = rng.uniform(0, 2 * math.pi)
            cx, cy = x0 + cw / 2 + math.cos(t) * r, y0 + ch / 2 + math.sin(t) * r
            angle = t - math.pi / 2 + rng.uniform(-0.6, 0.6)   # tips outward
            length = rng.uniform(0.42, 0.55) * ch
            shade = (0.72 + 0.28 * k / 10) * rng.uniform(0.9, 1.05)
            lh, lw = leaf_a.shape
            s = length / max(lh, lw)
            reach = int(length * 0.6) + 2
            ys, xs = np.mgrid[max(y0, int(cy) - reach):min(y0 + ch, int(cy) + reach), max(x0, int(cx) - reach):min(x0 + cw, int(cx) + reach)]
            dx, dy = xs - cx, ys - cy
            ca, sa = math.cos(-angle), math.sin(-angle)
            sx, sy = (dx * ca - dy * sa) / s + lw / 2, (dx * sa + dy * ca) / s + lh / 2
            inside = (sx >= 0) & (sx < lw - 1) & (sy >= 0) & (sy < lh - 1)
            ix, iy = np.clip(sx.astype(int), 0, lw - 1), np.clip(sy.astype(int), 0, lh - 1)
            a = leaf_a[iy, ix] * inside
            c = np.clip(leaf_rgb[iy, ix] / mean * neutral * shade, 0, 1)
            region = (slice(ys[0, 0], ys[-1, 0] + 1), slice(xs[0, 0], xs[0, -1] + 1))
            rgb[region] = c * a[..., None] + rgb[region] * (1 - a[..., None])
            alpha[region] = a + alpha[region] * (1 - a)
    # The bark strip: a piece of the bark about as wide as a trunk's girth is to the height the
    # strip repeats over (Builder.tube: around in the strip, up 6 times a metre of a 1 m tree).
    bark = pixels('Bark012_Color.jpg')[..., :3]
    bx = int(size * BARK_U)
    bw = size - bx
    bh, bwid = bark.shape[0], int(bark.shape[1] * 0.8)
    rows = (np.arange(size) * bh / size).astype(int)
    cols = (np.arange(bw) * bwid / bw).astype(int)
    rgb[:, bx:] = bark[rows][:, cols]
    alpha[:, bx:] = 1
    image = bpy.data.images.new('photo-atlas', size, size, alpha=True)   # bytes: values as sRGB
    image.pixels.foreach_set(np.dstack([rgb, alpha]).ravel())
    image.alpha_mode = 'STRAIGHT'
    return image


# ---- the pictures: billboard views, impostor views and the sprigs --------------------------------

SIDES = 6       # billboard views, every 180 / SIDES deg (a quad shows one from the front, its mirror from behind)
VIEW = 256      # px per billboard view
FRAME = 1.2     # m a billboard view covers, round (0, 0.5) in the game
GRID = 8        # impostor views per side
CELL = 64       # px per impostor view


def emitting(image, what):
    """A material that shows what the pictures need, emitted as it is and cut out by the
    atlas's alpha: 'colour' (leaves untinted: the game tints them) times the occlusion;
    'leaves' (white leaves, black wood); 'normal' (rg the normal in the view, b leaves)."""
    m = bpy.data.materials.new(what)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    new, link = nt.nodes.new, nt.links.new
    out, tex = new('ShaderNodeOutputMaterial'), new('ShaderNodeTexImage')
    tex.image = image
    coords, split, leaf = new('ShaderNodeTexCoord'), new('ShaderNodeSeparateXYZ'), new('ShaderNodeMath')
    leaf.operation = 'LESS_THAN'
    leaf.inputs[1].default_value = BARK_U
    link(coords.outputs['UV'], split.inputs[0])
    link(split.outputs['X'], leaf.inputs[0])
    emit = new('ShaderNodeEmission')
    if what == 'colour':
        shade, ao = new('ShaderNodeMix'), new('ShaderNodeVertexColor')   # RGBA mixes: A is input 6, B 7, the result output 2
        shade.data_type, shade.blend_type = 'RGBA', 'MULTIPLY'
        shade.inputs[0].default_value = 1
        ao.layer_name = 'Col'
        link(tex.outputs['Color'], shade.inputs[6])
        link(ao.outputs['Color'], shade.inputs[7])
        link(shade.outputs[2], emit.inputs['Color'])
    elif what == 'leaves':
        link(leaf.outputs[0], emit.inputs['Color'])
    else:
        geo, to_view = new('ShaderNodeNewGeometry'), new('ShaderNodeVectorTransform')
        to_view.vector_type, to_view.convert_from, to_view.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
        link(geo.outputs['Normal'], to_view.inputs['Vector'])
        sep, combine = new('ShaderNodeSeparateXYZ'), new('ShaderNodeCombineXYZ')
        link(to_view.outputs['Vector'], sep.inputs['Vector'])
        for axis in ('X', 'Y'):
            half = new('ShaderNodeMath')
            half.operation = 'MULTIPLY_ADD'
            half.inputs[1].default_value = 0.5
            half.inputs[2].default_value = 0.5
            link(sep.outputs[axis], half.inputs[0])
            link(half.outputs[0], combine.inputs[axis])
        link(leaf.outputs[0], combine.inputs['Z'])
        link(combine.outputs['Vector'], emit.inputs['Color'])
    clear, cut, solid = new('ShaderNodeBsdfTransparent'), new('ShaderNodeMixShader'), new('ShaderNodeMath')
    solid.operation = 'GREATER_THAN'
    solid.inputs[1].default_value = 0.5
    link(tex.outputs['Alpha'], solid.inputs[0])
    link(solid.outputs[0], cut.inputs[0])
    link(clear.outputs[0], cut.inputs[1])
    link(emit.outputs[0], cut.inputs[2])
    link(cut.outputs[0], out.inputs['Surface'])
    return m


scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.cycles.max_bounces = 0
scene.cycles.transparent_max_bounces = 128   # deep in a crown, many cut-out leaves overlap
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.color_depth = '8'
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.world = bpy.data.worlds.new('none')
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
cam.data.clip_start, cam.data.clip_end = 0.01, 20
scene.collection.objects.link(cam)
scene.camera = cam


def render(res):
    scene.render.resolution_x = scene.render.resolution_y = res
    path = os.path.join(OUT, '_view.png')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = 'Non-Color'   # the bytes as they are
    w, h = image.size
    px = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    os.remove(path)
    return px.reshape(h, w, 4)


def shoot(centre, d, size, res):
    """A picture of what is shown, from direction d towards centre, size m across."""
    cam.data.ortho_scale = size
    cam.location = centre + d * 5
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    return render(res)


def save(pixels, name, data=False):
    image = bpy.data.images.new(name, pixels.shape[1], pixels.shape[0], alpha=True)
    image.colorspace_settings.name = 'Non-Color'   # data or not, the bytes are what was rendered
    image.pixels.foreach_set(np.clip(pixels, 0, 1).astype(np.float32).ravel())
    image.filepath_raw = os.path.join(OUT, name)
    image.file_format = 'PNG'
    image.save()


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


def game_to_blender(v):
    return Vector((-v[0], -v[2], v[1]))


def view_direction(i, j):
    """The view of impostor cell (i, j), from the tree towards the camera, in the game's axes."""
    a = Vector((i / (GRID - 1), j / (GRID - 1))) * 2 - Vector((1, 1))
    px, pz = (a.x + a.y) / 2, (a.x - a.y) / 2
    return Vector((px, 1 - abs(px) - abs(pz), pz)).normalized()


def aim(d_game, centre):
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


def side_views(objs, material):
    """The billboard views of objs: SIDES views side by side."""
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(material)
        o.hide_render = False
    centre = Vector((0, 0, 0.5))
    views = [shoot(centre, Vector((-math.sin(a), -math.cos(a), 0)), FRAME, VIEW) for a in (k * math.pi / SIDES for k in range(SIDES))]
    for o in objs:
        o.hide_render = True
    return np.concatenate(views, axis=1)


# The impostors' frame, the same for every kind: a sphere round (0, 0.5) holding them all.
centre = Vector((0, 0, 0.5))
radius = max((o.matrix_world @ p.co - centre).length for t, l in parts.values() for o in (t, l) for p in o.data.vertices) * 1.02


def impostor_views(objs, material):
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(material)
        o.hide_render = False
    cam.data.ortho_scale = 2 * radius
    sheet = np.zeros((GRID * CELL, GRID * CELL, 4), np.float32)
    for j in range(GRID):
        for i in range(GRID):
            aim(view_direction(i, j), centre)
            sheet[j * CELL:(j + 1) * CELL, i * CELL:(i + 1) * CELL] = render(CELL)
    for o in objs:
        o.hide_render = True
    return sheet


atlas = photo_atlas()
colour, leaves, normal = (emitting(atlas, what) for what in ('colour', 'leaves', 'normal'))
billboards, crowns, impostor, impostor_normal = [], [], [], []
for v in KINDS:   # bottom up in the billboards' pictures, left to right in the impostor's
    t, l = parts[v['id']]
    billboards += [side_views((t, l), colour), side_views((t, l), leaves)]
    crowns.append(side_views((l,), colour))
    scene.view_settings.view_transform = 'Standard'
    impostor.append(impostor_views((t, l), colour))
    scene.view_settings.view_transform = 'Raw'
    impostor_normal.append(impostor_views((t, l), normal))
    scene.view_settings.view_transform = 'Standard'


def bounds(views, margin, threshold=0.3):
    """The part of the views (alike in size) that shows anything: left, bottom, right, top, 0 to 1.
    The game draws no more of the quads: empty pixels cost as much as a tree's."""
    seen = np.max([v[..., 3] for v in views], axis=0) > threshold
    size = seen.shape[0]
    ys, xs = np.where(seen)
    low = [max(0, int(v.min()) - margin) / size for v in (xs, ys)]
    high = [min(size, int(v.max()) + 1 + margin) / size for v in (xs, ys)]
    return [round(v, 4) for v in low + high]


def cells(sheet, size):
    return [sheet[y:y + size, x:x + size] for y in range(0, sheet.shape[0], size) for x in range(0, sheet.shape[1], size)]


crops = {
    'billboards': [[bounds([view], 3) for view in cells(sheet, VIEW)] for sheet in billboards[::2]],
    'impostor': [bounds(cells(sheet, CELL), 2) for sheet in impostor],
}
for k in range(0, len(billboards), 2):   # the leaves' cover where the tree is, transparent elsewhere
    billboards[k + 1][..., 3] = billboards[k][..., 3]
save(dilate(np.concatenate(billboards, axis=0), 6), 'billboards.png')
save(dilate(np.concatenate(crowns, axis=0), 6), 'crowns.png')
save(dilate(np.concatenate(impostor, axis=1), 4), 'impostor.png')
save(dilate(np.concatenate(impostor_normal, axis=1), 4), 'impostor-normal.png', data=True)

sprigs = []
for k in range(4):
    o = sprig(k).mesh(f'sprig{k}')
    o.data.materials.append(colour)
    sprigs.append(shoot(Vector((0, 0, 0)), Vector((0, -1, 0)), SPRIG, 256))
    o.hide_render = True


def full(picture):
    """How far out a sprig's picture is at least half leaves, as a share of its half size: past
    it are single leaves, which an aircraft brushes through."""
    size = picture.shape[0]
    ys, xs = np.mgrid[0:size, 0:size]
    out, rings = np.hypot(xs + 0.5 - size / 2, ys + 0.5 - size / 2) / (size / 2), 32
    for k in range(4, rings):
        ring = (out >= k / rings) & (out < (k + 1) / rings)
        if (picture[..., 3][ring] > 0.5).mean() < 0.5:
            return k / rings
    return 1.0


def game(p):
    return [round(-p.x, 3), round(p.z, 3), round(-p.y, 3)]


THICK = 0.01   # limbs thinner than this at their start are twigs: not solid
# Transparent border shared by the rotated leaf cards, with eight texels for filtering.
size = sprigs[0].shape[0]
ys, xs = np.where(np.max([s[..., 3] for s in sprigs], axis=0) > 0)
border = min(xs.min(), ys.min(), size - 1 - xs.max(), size - 1 - ys.max())
crops['sprigScale'] = 1 - 2 * max(0, int(border) - 8) / size
# glTF UVs run from the top of the PNG. Blender writes the bottom scanline first.
crops['sprigs'] = [bounds([s[::-1]], 8, 0) for s in sprigs[2:] + sprigs[:2]]
cover = [full(s) for s in sprigs]
json.dump({kind: {
    'height': round(height, 4),
    'wood': [[*game(p), round(r, 4), *game(q), round(s, 4)] for path in tubes for (p, r), (q, s) in zip(path, path[1:]) if r >= THICK],
    'leaves': [[*game(c), round(half * cover[cell], 4)] for c, half, cell in balls],
} for kind, (tubes, balls, height) in solid.items()}, open(os.path.join(OUT, 'solids.json'), 'w'), separators=(',', ':'))
save(np.concatenate([np.concatenate(sprigs[0:2], axis=1), np.concatenate(sprigs[2:4], axis=1)], axis=0), 'sprigs.png')
for name, out in (('Bark012_Color.jpg', 'bark.jpg'), ('Bark012_NormalGL.jpg', 'bark-normal.jpg')):
    image = bpy.data.images.load(os.path.join(TEXTURES, name))   # 1024 px is plenty for a trunk
    image.colorspace_settings.name = 'Non-Color'
    image.scale(1024, 1024)
    scene.render.image_settings.file_format, scene.render.image_settings.color_mode = 'JPEG', 'RGB'
    scene.render.image_settings.quality = 88
    image.save_render(os.path.join(OUT, out), scene=scene)

# The impostors' frame in the game's axes, for a tree 1 m tall.
json.dump({
    'kinds': [v['id'] for v in KINDS],
    'sides': SIDES,
    'grid': GRID,
    'centre': [-centre.x, centre.z, -centre.y],
    'radius': radius,
    'barkU': BARK_U,
    'crops': crops,
    'triangles': triangles,
}, open(os.path.join(OUT, 'trees.json'), 'w'), indent=2)
print('TREES ' + ', '.join(f"{k}: trunk {n['trunk']}, clusters {n['clusters']}" for k, n in triangles.items()))
