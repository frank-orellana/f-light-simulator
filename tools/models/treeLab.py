# Tree lab: the same broad tree made by several techniques, to compare how they look and
# what they cost (docs/TREES.md, "Tree lab"). Run through trees.ts (pnpm trees lab):
#
#   blender --background --factory-startup --python treeLab.py -- <out_dir> <atlas.png> [previews_dir]
#
# Writes <out_dir>/<id>.glb (one mesh, lab_<id>, a tree 1 m tall, foot at the origin) and
# lab.json (the list, with triangles and whether the leaves are cut out). Every model uses
# the oak's atlas (trees.py): leaf clumps left of BARK_U, bark right of it. Vertex colours
# hold ambient occlusion: dark deep in the crown and under it, light at its rim and top.
# The game's axes are Blender's (-x, z, -y) once imported (see trees.py).
import bpy, bmesh, json, math, os, random, sys
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

args = sys.argv[sys.argv.index('--') + 1:]
OUT, ATLAS = args[0], args[1]
PREVIEWS = args[2] if len(args) > 2 else None

BARK_U = 0.875
INSET = 0.01
CLUMPS = [(col * BARK_U / 2 + INSET, row * 0.5 + INSET, (col + 1) * BARK_U / 2 - INSET, (row + 1) * 0.5 - INSET)
          for row in range(2) for col in range(2)]
BARK = (BARK_U + 0.01, 0.99)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
atlas_image = bpy.data.images.load(ATLAS)


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


class Crown:
    """The crown's ellipsoid: the leaves' normals point out of it, its depth gives occlusion."""
    def __init__(self, centre, radii):
        self.centre, self.radii = Vector(centre), Vector(radii)

    def local(self, p):
        d = p - self.centre
        return Vector((d.x / self.radii.x, d.y / self.radii.y, d.z / self.radii.z))

    def normal(self, p):
        q = self.local(p)
        n = Vector((q.x / self.radii.x, q.y / self.radii.y, q.z / self.radii.z))
        return n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))

    def occlusion(self, p):
        """1 open, lower shaded: by depth in the crown, darker low in it and under it."""
        depth = min(1.0, self.local(p).length)
        bottom = self.centre.z - self.radii.z
        if p.z < bottom:   # under the crown: the trunk in its shade
            return 0.55 + 0.15 * clamp(1 - p.z / max(bottom, 1e-3), 0, 1)
        up = clamp((p.z - bottom) / (2 * self.radii.z), 0, 1)
        return clamp((0.5 + 0.5 * depth ** 1.5) * (0.8 + 0.2 * up), 0.4, 1.0)

    def point(self, rng, scale_lo, scale_hi, floor):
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
        while True:
            q = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
            if q.length <= 1:
                p = self.centre + Vector((q.x * self.radii.x, q.y * self.radii.y, q.z * self.radii.z))
                if p.z > floor:
                    return p


class Builder:
    def __init__(self, crown):
        self.crown = crown
        self.verts, self.normals, self.colours, self.faces, self.uvs = [], [], [], [], []

    def vert(self, p, n, ao):
        self.verts.append(Vector(p))
        self.normals.append(Vector(n).normalized())
        self.colours.append(ao)
        return len(self.verts) - 1

    def face(self, idx, uv):
        self.faces.append(idx)
        self.uvs.append(uv)

    def tube(self, path, sides):
        """A tapered tube along path [(point, radius)], bark UVs repeating along it."""
        if len(path) < 2:
            return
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
        colours = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, ao in enumerate(self.colours):
            colours.data[i].color = (ao, ao, ao, 1.0)
        mesh.color_attributes.active_color = colours
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices([tuple(n) for n in self.normals])
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        return obj


OAK_CROWN = Crown((0, 0, 0.66), (0.42, 0.42, 0.32))
FLOOR = 0.36   # no leaves below this


def oak_limbs(build, rng, count=5, sides=6, sub=2):
    """The oak's skeleton (as trees.py): a stout trunk forking into spreading limbs."""
    crown, fork = build.crown, 0.3
    build.tube([(Vector((0, 0, -0.02)), 0.036), (Vector((0, 0, fork * 0.5)), 0.03), (Vector((0, 0, fork + 0.02)), 0.027)], sides)
    tips = []
    for k in range(count):
        a = 2 * math.pi * (k + rng.uniform(-0.25, 0.25)) / count
        rise = rng.uniform(0.35, 0.75)
        start = Vector((0, 0, fork - 0.01))
        end = crown.centre + Vector((math.cos(a) * crown.radii.x * 0.8 * math.cos(rise), math.sin(a) * crown.radii.y * 0.8 * math.cos(rise),
                                     crown.radii.z * 0.8 * math.sin(rise) - 0.05))
        mid = start.lerp(end, 0.5) + Vector((0, 0, 0.05))
        build.tube([(start, 0.017), (mid, 0.011), (end, 0.005)], max(3, sides - 2))
        tips.append(end)
        for _ in range(sub):
            twig = mid.lerp(end, 0.4) + (crown.point(rng, 0.85, 0.85, FLOOR) - mid).normalized() * 0.16
            build.tube([(mid.lerp(end, 0.4), 0.006), (twig, 0.002)], 3)
            tips.append(twig)
    return tips


# ---- 1. leaf cards with occlusion (the oak's LOD0, shaded) -------------------------------------

def cards_ao():
    rng = random.Random('cards')
    build = Builder(OAK_CROWN)
    tips = oak_limbs(build, rng)
    for _ in range(300):
        if rng.random() < 0.57:
            t = rng.choice(tips)
            p = t + Vector((rng.gauss(0, 0.09), rng.gauss(0, 0.09), rng.gauss(0, 0.06)))
        else:
            p = OAK_CROWN.point(rng, 0.55, 1.0, FLOOR)
        build.card(rng, p, 0.15 * rng.uniform(0.85, 1.15))
    return build


# ---- 2. space colonization (Runions, Lane, Prusinkiewicz 2007) ---------------------------------

def space_colonization():
    """Branches grow step by step towards points spread through the crown (free space),
    each point claimed by its nearest branch tip and removed once reached. Radii by the
    pipe model: a branch's area is the sum of its children's."""
    rng = random.Random('colonization')
    crown = OAK_CROWN
    build = Builder(crown)
    step, reach, kill = 0.028, 0.22, 0.05
    points = [crown.inside(rng, FLOOR) for _ in range(900)]
    nodes, parent = [Vector((0, 0, -0.02))], [-1]
    while nodes[-1].z < 0.32:   # the trunk, straight up to the crown
        nodes.append(nodes[-1] + Vector((0, 0, step)))
        parent.append(len(nodes) - 2)
    for _ in range(160):
        tree = KDTree(len(nodes))
        for i, p in enumerate(nodes):
            tree.insert(p, i)
        tree.balance()
        pull = {}
        for a in points:
            _, i, dist = tree.find(a)
            if dist < reach:
                pull.setdefault(i, Vector()).__iadd__((a - nodes[i]).normalized())
        if not pull:
            break
        grown = []
        for i, s in pull.items():
            d = (s.normalized() + Vector((0, 0, 0.12))).normalized()   # a little light-seeking
            p = nodes[i] + d * step
            if tree.find(p)[2] < step * 0.6 or any((p - g).length < step * 0.6 for g in grown):
                continue   # a node pulled two ways grows the same twig again and again
            nodes.append(p)
            parent.append(i)
            grown.append(p)
        if not grown:
            break
        near = KDTree(len(grown))
        for i, p in enumerate(grown):
            near.insert(p, i)
        near.balance()
        points = [a for a in points if near.find(a)[2] > kill]
    children = [[] for _ in nodes]
    for i, p in enumerate(parent):
        if p >= 0:
            children[p].append(i)
    radius = [0.0] * len(nodes)
    for i in reversed(range(len(nodes))):
        radius[i] = max(0.0016, sum(radius[c] ** 2.5 for c in children[i]) ** (1 / 2.5)) if children[i] else 0.0016
    scale = 0.036 / radius[0]
    radius = [r * scale if r * scale < 0.036 else 0.036 for r in radius]
    # Chains: follow the thickest child; the others start chains of their own.
    stack = [0]
    while stack:
        start = stack.pop()
        chain = [start] if parent[start] < 0 else [parent[start], start]
        i = start
        while children[i]:
            kids = sorted(children[i], key=lambda c: -radius[c])
            stack.extend(kids[1:])
            i = kids[0]
            chain.append(i)
        thick = max(radius[c] for c in chain)
        if thick < 0.003:
            continue   # a twig: its leaves stand for it
        keep = 2 if thick > 0.008 else 3
        path = [(nodes[c], radius[c]) for k, c in enumerate(chain) if k % keep == 0 or k == len(chain) - 1]
        if len(chain) > 1 and parent[start] >= 0:   # a side branch starts as thin as it is
            path[0] = (path[0][0], min(path[0][1], radius[start] * 1.2))
        build.tube(path, 6 if thick > 0.012 else 4 if thick > 0.006 else 3)
    tips = [nodes[i] for i in range(len(nodes)) if not children[i]]
    rng.shuffle(tips)
    for p in tips[:300]:
        build.card(rng, p + Vector((0, 0, 0.01)), 0.15 * rng.uniform(0.85, 1.15))
    return build


# ---- 3. Weber-Penn (1995): branches by level, set by parameters ----------------------------------

def weber_penn():
    """A trunk; on it level-1 branches at a turn of 140 deg each, their length by the crown's
    shape at that height, angled down less higher up and curving up; on those level-2
    branches; leaves along the level-2 branches."""
    rng = random.Random('weber-penn')
    crown = OAK_CROWN
    build = Builder(crown)
    top = 0.8
    trunk = [(Vector((rng.gauss(0, 0.006), rng.gauss(0, 0.006), top * k / 9)), 0.034 * (1 - 0.85 * k / 9)) for k in range(10)]
    trunk[0] = (Vector((0, 0, -0.02)), 0.036)
    build.tube(trunk, 6)
    turn = rng.uniform(0, 2 * math.pi)
    count = 18
    for k in range(count):
        t = 0.38 + 0.6 * k / (count - 1)      # height on the trunk, as a share of its length
        base = Vector((0, 0, t * top))
        shape = 1 - ((t - 0.38) / 0.6) ** 1.6   # Weber-Penn's "tend flame": long low, short high
        length = 0.5 * (0.2 + 0.8 * shape)
        down = math.radians(78 - 50 * (t - 0.38) / 0.6 + rng.uniform(-8, 8))
        turn += math.radians(140 + rng.uniform(-15, 15))
        d = Vector((math.cos(turn) * math.sin(down), math.sin(turn) * math.sin(down), math.cos(down)))
        path, p, r0 = [], base.copy(), 0.013 * (0.4 + 0.6 * shape)
        for s in range(5):
            path.append((p.copy(), r0 * (1 - 0.8 * s / 4)))
            d = (d + Vector((0, 0, 0.07))).normalized()    # curving up
            p = p + d * (length / 4)
        build.tube(path, 5 if r0 > 0.009 else 4)
        # Level 2: along the outer two thirds of the branch.
        for j in range(7):
            u = 0.25 + 0.75 * (j + rng.uniform(0, 0.8)) / 7
            seg = min(3, int(u * 4))
            at = path[seg][0].lerp(path[min(seg + 1, 4)][0], u * 4 - seg)
            side = d.cross(Vector((0, 0, 1)))
            side = side.normalized() if side.length > 1e-6 else Vector((1, 0, 0))
            side.rotate(Matrix.Rotation(math.radians(140 * j + rng.uniform(-30, 30)), 3, d))
            twig_dir = (d * 0.5 + side + Vector((0, 0, 0.35))).normalized()
            tl = length * 0.38 * (1 - 0.5 * u)
            end = at + twig_dir * tl
            build.tube([(at, 0.003), (at.lerp(end, 0.5), 0.002), (end, 0.0012)], 3)
            for q in range(3):
                build.card(rng, at.lerp(end, 0.45 + 0.27 * q) + Vector((0, 0, 0.012)), 0.12 * rng.uniform(0.85, 1.15))
        build.card(rng, path[-1][0], 0.14)
    return build


# ---- 4. L-system (Prusinkiewicz and Lindenmayer, ABOP fig. 1.25) ------------------------------

def l_system():
    """Rewriting rules grow the tree: each apex A turns into a segment and three new apices
    at fixed angles; older segments grow longer (F) and thicker (!). A turtle draws the
    result; leaves where the apices end."""
    rng = random.Random('l-system')
    d1, d2, a, lr, vr, n = 94.74, 132.63, 18.95, 1.109, 1.732, 5
    # Symbols: ('F', length) ('!', width) ('/', deg) ('&', deg) ('[',) (']',) ('A',)
    word = [('!', 1.0), ('F', 80.0), ('/', 45.0), ('A',)]   # ABOP starts with F(200): a taller trunk
    for _ in range(n):
        out = []
        for s in word:
            if s[0] == 'A':
                out += [('!', vr), ('F', 50.0), ('[',), ('&', a), ('F', 50.0), ('A',), (']',), ('/', d1),
                        ('[',), ('&', a), ('F', 50.0), ('A',), (']',), ('/', d2), ('[',), ('&', a), ('F', 50.0), ('A',), (']',)]
            elif s[0] == 'F':
                out.append(('F', s[1] * lr))
            elif s[0] == '!':
                out.append(('!', s[1] * vr))
            else:
                out.append(s)
        word = out
    # The turtle: heading H, left L, up U (columns of a matrix), z up.
    pos, width = Vector((0, 0, 0)), 1.0
    frame = Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0))).transposed()  # heading up (z), left x, up y
    stack, segments, apices = [], [], []
    for s in word:
        c = s[0]
        if c == 'F':
            h = frame.col[0]
            new = pos + h * s[1]
            segments.append((pos.copy(), new.copy(), width))
            pos = new
        elif c == '!':
            width = s[1]
        elif c == '/':
            frame = frame @ Matrix.Rotation(math.radians(s[1]), 3, 'X')
        elif c == '&':
            frame = frame @ Matrix.Rotation(math.radians(s[1]), 3, 'Y')
        elif c == '[':
            stack.append((pos.copy(), frame.copy(), width))
        elif c == ']':
            pos, frame, width = stack.pop()
        elif c == 'A':
            apices.append(pos.copy())
    # Fit to a tree 1 m tall, its crown from the apices.
    # Fit in a tree 1 m tall and 0.84 m wide, like the oak: the rules alone make it wider.
    top = max(q.z for p, q, w in segments)
    wide = max(max(abs(q.x), abs(q.y)) for p, q, w in segments)
    fit = Vector((0.42 / wide, 0.42 / wide, 0.96 / top))
    def k(v):
        return Vector((v.x * fit.x, v.y * fit.y, v.z * fit.z))
    segments = [(k(p), k(q), w) for p, q, w in segments]
    apices = [k(p) for p in apices]
    xs = [p.x for p in apices]; ys = [p.y for p in apices]; zs = [p.z for p in apices]
    centre = Vector((sum(xs) / len(xs), sum(ys) / len(ys), (min(zs) + max(zs)) / 2))
    radii = Vector((max(abs(x - centre.x) for x in xs), max(abs(y - centre.y) for y in ys), (max(zs) - min(zs)) / 2)) * 1.05
    build = Builder(Crown(centre, radii))
    widest = max(w for _, _, w in segments)
    for p, q, w in segments:
        r = 0.034 * (w / widest) ** 0.75
        if r < 0.003:
            continue
        build.tube([(p, r), (q, r * 0.92)], 6 if r > 0.012 else 4 if r > 0.005 else 3)
    for p in apices:
        build.card(rng, p, 0.15 * rng.uniform(0.85, 1.15))
    return build


# ---- 5. solid clumps (stylized: no cut-out leaves) ---------------------------------------------

def opaque_leaf_uv():
    """A spot in the atlas inside a leaf, bright: the clumps' colour. Inside one upside down
    too: the game samples the atlas with v the other way (the oak's cards do not show it)."""
    w, h = atlas_image.size
    px = np.empty(w * h * 4, np.float32)
    atlas_image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    best, at = -1, (0.2, 0.25)
    for y in range(h // 8, h // 2, 3):
        for x in range(w // 16, int(w * BARK_U / 2), 3):
            r, g, b, a = px[y, x]
            if a > 0.99 and px[h - 1 - y, x][3] > 0.99 and g > best:
                best, at = g, ((x + 0.5) / w, (y + 0.5) / h)
    return at


def clumps():
    rng = random.Random('clumps')
    build = Builder(OAK_CROWN)
    tips = oak_limbs(build, rng)
    uv = opaque_leaf_uv()
    for t in tips:
        build.blob(rng, t + Vector((0, 0, 0.04)), rng.uniform(0.13, 0.17), uv)
    for _ in range(14):
        build.blob(rng, OAK_CROWN.point(rng, 0.55, 0.8, FLOOR + 0.04), rng.uniform(0.12, 0.17), uv)
    return build


MODELS = [
    ('cards_ao', cards_ao, True),
    ('space_colonization', space_colonization, True),
    ('weber_penn', weber_penn, True),
    ('l_system', l_system, True),
    ('clumps', clumps, False),
]

os.makedirs(OUT, exist_ok=True)
listing = []
for ident, make, cut_out in MODELS:
    obj = make().mesh(f'lab_{ident}')
    triangles = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    options = dict(filepath=os.path.join(OUT, f'{ident}.glb'), export_format='GLB', use_selection=True,
                   export_normals=True, export_texcoords=True, export_materials='NONE', export_yup=True)
    try:
        bpy.ops.export_scene.gltf(**options, export_vertex_color='ACTIVE')
    except TypeError:
        bpy.ops.export_scene.gltf(**options, export_colors=True)
    listing.append({'id': ident, 'triangles': triangles, 'cutOut': cut_out})
    print(f'{ident}: {triangles} triangles')
    obj.hide_render = True
json.dump({'models': listing}, open(os.path.join(OUT, 'lab.json'), 'w'), indent=2)


# ---- previews (optional): all side by side, lit, occlusion shown ----------------------------------

if PREVIEWS:
    os.makedirs(PREVIEWS, exist_ok=True)
    lit = bpy.data.materials.new('lit')
    lit.use_nodes = True
    nodes, links = lit.node_tree.nodes, lit.node_tree.links
    bsdf = nodes['Principled BSDF']
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = atlas_image
    ao = nodes.new('ShaderNodeVertexColor')
    ao.layer_name = 'Col'
    tint = nodes.new('ShaderNodeMix')
    tint.data_type, tint.blend_type = 'RGBA', 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1
    tint.inputs['B'].default_value = (0.35, 0.5, 0.2, 1)
    shade = nodes.new('ShaderNodeMix')
    shade.data_type, shade.blend_type = 'RGBA', 'MULTIPLY'
    shade.inputs['Factor'].default_value = 1
    links.new(tex.outputs['Color'], tint.inputs['A'])
    links.new(tint.outputs['Result'], shade.inputs['A'])
    links.new(ao.outputs['Color'], shade.inputs['B'])
    links.new(shade.outputs['Result'], bsdf.inputs['Base Color'])
    links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    for k, obj in enumerate(o for o in scene.objects if o.name.startswith('lab_')):
        obj.data.materials.append(lit)
        obj.hide_render = False
        obj.location.x = k * 1.1
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new('sky')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.6, 0.75, 1)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 5.8
    scene.collection.objects.link(cam)
    cam.matrix_world = Matrix.Translation((2.2, -6, 0.5)) @ Matrix.Rotation(math.radians(90), 4, 'X')
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 1600, 320
    scene.view_settings.view_transform = 'Standard'
    scene.render.filepath = os.path.join(PREVIEWS, 'lab.png')
    bpy.ops.render.render(write_still=True)

print('TREELAB ' + ', '.join(f"{m['id']} {m['triangles']}" for m in listing))
