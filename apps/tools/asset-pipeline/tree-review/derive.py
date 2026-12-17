"""Derive review meshes and collision from one packed Sapling master."""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'models'))
from tree_views import CELL, GRID, SIDES, VIEW, game_to_blender, side_direction, view_direction

master = Path(bpy.data.filepath)
key = master.stem.split('-')[0]
out = master.parent / key
out.mkdir(exist_ok=True)
scene = bpy.context.scene
leaves = bpy.data.objects['leaves']
curves = bpy.data.objects['tree_curves'].data


def array(data, attr, n):
    values = np.empty(len(data)*n, 'f')
    data.foreach_get(attr, values)
    return values.reshape(-1, n)


cards = array(leaves.data.vertices, 'co', 3).reshape(-1, 4, 3)
centres = cards.mean(axis=1)
height = float(cards[:, :, 2].max())
paths = array(curves.position_data, 'vector', 3)
radii = array(curves.attributes['radius'].data, 'value', 1).ravel()
segments = np.array([(c.first_point_index, c.points_length) for c in curves.curves])
origin = np.array([0, 0, height/2])
radius = float(np.linalg.norm(cards-origin, axis=2).max()/height)*1.12


def bake():
    # Isolate a neighbourhood around a real shoot on the front of the crown.
    target = np.array([0, centres[:, 1].min()*.72, height*.64])
    anchor = centres[np.linalg.norm(centres-target, axis=1).argmin()]
    # Sparse crown tips can give a bake of disconnected needles. Prefer a
    # compact neighbourhood nearby when the outermost shoot is isolated.
    nearby = np.argsort(np.linalg.norm(centres-anchor, axis=1))[:160:10]
    groups = [np.argpartition(np.linalg.norm(centres-centres[i],axis=1),27)[:28] for i in nearby]
    subset = cards[min(groups, key=lambda g: np.ptp(cards[g],axis=(0,1))[[0,2]].max())]
    for obj in scene.objects:
        obj.hide_render = True
    mesh = bpy.data.meshes.new('Spray')
    mesh.from_pydata(subset.reshape(-1, 3).tolist(), [], np.arange(subset.size//3).reshape(-1,4).tolist())
    mesh.uv_layers.new().uv.foreach_set('vector', np.tile(np.array([1,0,1,1,0,1,0,0], 'f'), len(subset)))
    mesh.materials.append(leaves.data.materials[0])
    scene.collection.objects.link(bpy.data.objects.new('Spray', mesh))
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 32
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.render.resolution_percentage = 100
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (1,1,1,1)
    bpy.ops.object.light_add(type='SUN', rotation=(.7,-.2,0))
    bpy.context.object.data.energy = 2
    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = float(np.ptp(subset, axis=(0,1))[[0,2]].max())*1.03
    cam.location = Vector((subset.max((0,1))+subset.min((0,1)))/2) + Vector((0,-4,0))
    cam.rotation_euler = (math.pi/2,0,0)
    scene.render.filepath = str(out/'spray.png')
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    alpha = np.empty(512*512*4, 'f')
    image.pixels.foreach_get(alpha)
    alpha = alpha.reshape(512,512,4)[:,:,3]
    mask = bpy.data.images.new('Leaf mask',512,512,alpha=False)
    mask.colorspace_settings.name = 'Non-Color'
    pixels = np.repeat(alpha.ravel(),4)
    pixels[3::4] = 1
    mask.pixels.foreach_set(pixels)
    mask.filepath_raw = str(out/'mask.png')
    mask.file_format = 'PNG'
    mask.save()
    return alpha


def write(name, xyz, uv, faces):
    vertices = np.column_stack((xyz.reshape(-1,3)/height, uv.reshape(-1,2))).astype('<f4')
    indices = np.asarray(faces, '<u4').ravel()
    assert indices.max() < len(vertices) and np.isfinite(vertices).all()
    vertices.tofile(out/(name+'.vertices'))
    indices.tofile(out/(name+'.indices'))
    return len(indices)//3


def game(p):
    return [-float(p[0])/height, float(p[2])/height, -float(p[1])/height]


solid = dict(height=height, wood=[], leaves=[])


def limbs(level):
    verts, uv, faces = [], [], []
    for start, count in segments:
        end = start+count
        p, r = paths[start:end], radii[start:end]
        if not level:
            thick = .002 if start == 0 else .01
            for i in np.flatnonzero(r[:-1] >= height*thick):
                solid['wood'].append([*game(p[i]), float(r[i])/height, *game(p[i+1]), float(r[i+1])/height])
        # Keep longer silhouette limbs at a smaller diameter than short interior twigs.
        reach = np.linalg.norm(p[-1]-p[0])/height
        threshold = (.0016, .0032) if key.startswith('P') else (.002, .005)
        limit = height*threshold[level]/(1+min(1, reach*5))
        if r.max() < limit:
            continue
        sides = 8 if r.max() > height*.015 else (5 if not level else 3)
        angle = np.linspace(0,2*math.pi,sides+1)
        axis = np.array([1.,0,0])
        base = len(verts)
        for i, point in enumerate(p):
            tangent = p[min(i+1,count-1)]-p[max(i-1,0)]
            cross = np.cross(tangent, axis)
            if np.linalg.norm(cross) < 1e-8:
                cross = np.cross(tangent, [0,1,0])
            cross /= max(1e-9, np.linalg.norm(cross))
            axis = np.cross(cross, tangent)
            axis /= max(1e-9, np.linalg.norm(axis))
            verts.extend(point+r[i]*(np.outer(np.cos(angle),axis)+np.outer(np.sin(angle),cross)))
            uv.extend((a/(2*math.pi), point[2]*.55) for a in angle)
            if i:
                for j in range(sides):
                    a = base+(i-1)*(sides+1)+j
                    b = a+sides+1
                    faces.extend(((a,a+1,b),(b,a+1,b+1)))
            if r[i] < limit*.55:
                break
    return write(f'wood{level}',np.array(verts),np.array(uv),faces)


def clusters(level):
    step = height*(.037 if not level else .072)
    # Rotate the partition so horizontal rows cannot line up with branch rings.
    basis = np.array(Euler((.68, .47, .81)).to_matrix())
    _, first, inverse, counts = np.unique(np.floor(centres @ basis/step), axis=0,
                                          return_index=True, return_inverse=True, return_counts=True)
    inverse = inverse.ravel()
    mid = np.stack([np.bincount(inverse, weights=v)/counts for v in centres.T],axis=1)
    mid = .55*mid + .45*centres[first]
    scale = step*np.minimum(1.68, .65+.23*np.sqrt(counts))
    if level:
        solid['leaves'] = [[*game(p), float(s)*.32/height] for p,s in zip(mid,scale) if s > step]
    # Fixed orientation per cell. Alternate sloped and upright sprays.
    rng = np.random.default_rng(714+level)
    az = rng.uniform(0,2*np.pi,len(mid))
    tilt = rng.uniform(-1.35,1.35,len(mid))
    x = np.stack([np.cos(az),np.sin(az),np.zeros_like(az)],1)
    y = np.stack([-np.sin(az)*np.sin(tilt),np.cos(az)*np.sin(tilt),np.cos(tilt)],1)
    z = np.cross(x,y)
    for shape, outline in outlines.items():
        poly = np.array(outline)
        u, v, w = (poly.T[:,None,:,None])
        xyz = mid[:,None,:]+scale[:,None,None]*(
            (u-.5)*x[:,None,:]+(v-.5)*y[:,None,:]+w*z[:,None,:])
        faces = np.array([[0,i,i+1] for i in range(1,len(poly)-1)])
        if shape == 'fold':
            faces = np.array([[0,1,4],[0,4,5],[1,2,3],[1,3,4]])
        indices = faces[None,:,:]+len(poly)*np.arange(len(mid))[:,None,None]
        stats[f'{shape}{level}'] = write(f'{shape}{level}',xyz,np.tile(poly[:,:2],(len(mid),1)),indices)
    return len(mid)


alpha = bake()
# Clip only transparent corners. Each cut is bounded by the nearest visible texel.
v, u = (np.array(np.where(alpha>.08))+.5)/512
a,b,c,d = [max(0,float(q.min())-.01) for q in (u+v,1-u+v,2-u-v,1+u-v)]
outlines = {
    'rect': [(0,0,0),(1,0,0),(1,1,0),(0,1,0)],
    'fit': [(a,0,0),(1-b,0,0),(1,b,0),(1,1-c,0),(1-c,1,0),(d,1,0),(0,1-d,0),(0,a,0)],
    'fold': [(0,0,0),(.5,0,.18),(1,0,0),(1,1,0),(.5,1,.18),(0,1,0)],
}
stats = {}
for level in range(2):
    stats[f'wood{level}'] = limbs(level)
    stats[f'cards{level}'] = clusters(level)
bark = bpy.data.images['pine.jpg' if key.startswith('P') else 'oak.jpg']
bark.scale(512,512)
bark.file_format = 'PNG'
bark.filepath_raw = str(out/'bark.png')
bark.save()
views = dict(sides=[list(side_direction(i)) for i in range(SIDES)], view=VIEW, grid=GRID, cell=CELL,
             directions=[list(game_to_blender(view_direction(i,j))) for j in range(GRID) for i in range(GRID)])
(out/'solids.json').write_text(json.dumps({key:solid}))
(out/'model.json').write_text(json.dumps(dict(stats=stats, radius=radius, height=height, **views)))
print(key, stats, len(solid['wood']), len(solid['leaves']), flush=True)
