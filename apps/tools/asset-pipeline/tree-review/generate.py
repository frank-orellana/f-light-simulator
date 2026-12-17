"""Run in a new background Blender process from the repository root."""
import ast
import json
import math
import random
import sys
from pathlib import Path

import addon_utils
import bpy
import numpy as np
from mathutils import Vector

OUT = Path('../data/trees/review').resolve()
OUT.mkdir(exist_ok=True)
sapling = addon_utils.enable('bl_ext.blender_org.sapling_tree_gen', default_set=False)
ROOT = Path(sapling.__file__).parent
PRESETS = {
    'O1': ('black_oak', 37, dict(baseSize=.19, leafScale=.34, leaves=14)),
    'O2': ('cambridge_oak', 51, dict(scale=15, ratio=.033, leafScale=.22, leaves=15)),
    'O3': ('coast_live_oak', 24, dict(scale=13, ratio=.041, leafScale=.29)),
    'P1': ('monterey_pine', 17, dict(scale=19, baseSize=.16, shape='0', branches=(0,85,29,0))),
    'P2': ('monterey_pine', 46, dict(scale=24, baseSize=.38, shape='0', branches=(0,46,25,0))),
    'P3': ('monterey_pine', 92, dict(scale=22, baseSize=.27, shape='2', branches=(0,61,36,0))),
}


def needles():
    """Paint five-needle bundles along a central shoot and four side shoots."""
    rng = random.Random(127)
    pixels = np.zeros((512, 512, 4), dtype='f')

    def stroke(a, b, width, color):
        xy = np.linspace(a, b, int(np.linalg.norm(b-a)*2)+2)
        for i in range(-width, width+1):
            x, y = (xy + [i, 0]).astype(int).clip(0, 511).T
            pixels[y, x] = (*color, 1)

    for dx, start, end in [(0,0,390), (-125,45,195), (125,75,215),
                           (-96,175,320), (100,215,332)]:
        a, b = np.array([256,start]), np.array([256+dx,end])
        stroke(a, b, 3, (.28,.19,.09))
        for t in np.linspace(.15, 1, 42):
            root = a + t*(b-a)
            angle = math.atan2(dx,end-start) + rng.uniform(-1,1)
            for _ in range(5):
                u = angle + rng.uniform(-.32,.32)
                tip = root + np.array([math.sin(u),math.cos(u)])*rng.uniform(68,114)
                stroke(root, tip, 0, np.array([.32,.47,.30])*rng.uniform(.65,1.32))
    img = bpy.data.images.new('Five-needle shoot', 512, 512, alpha=True)
    img.pixels.foreach_set(pixels.ravel())
    img.filepath_raw = str(OUT/'needles.png')
    img.file_format = 'PNG'
    img.save()
    return img


def build(key):
    preset, seed, changes = PRESETS[key]
    params = ast.literal_eval((ROOT/'presets'/f'{preset}.py').read_text())
    params.update(changes, seed=seed, scaleV=0)
    pine = key.startswith('P')
    if pine:
        params.update(length=(1,.37 if key == 'P2' else .31,.42,0), ratio=.016, curveV=(9,38,40,0),
                      downAngle=(0,83,48,0), barkTexture='pine', leaves=36, nrings={'P1':14, 'P2':10, 'P3':8}[key],
                      leafScale=.35, leafScaleX=1, leafScaleV=.12, leafMaterial=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    bpy.context.scene.cursor.location = (0,0,0)
    if bpy.ops.curve.tree_add(**params) != {'FINISHED'}:
        raise RuntimeError(f'Sapling failed for {key}')
    wood, foliage = bpy.data.objects['tree'], bpy.data.objects['leaves']
    mat = bpy.data.materials.new('Shoot' if pine else 'Oak cluster')
    nt = mat.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = needles() if pine else bpy.data.images.load(
        str(ROOT/'leaf_textures'/(params['leafTexture']+'.png')))
    shader = nt.nodes.get('Principled BSDF')
    nt.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    nt.links.new(tex.outputs['Alpha'], shader.inputs['Alpha'])
    shader.inputs['Roughness'].default_value = .8
    shader.inputs['Specular IOR Level'].default_value = .12
    foliage.data.materials.clear()
    foliage.data.materials.append(mat)
    graph = bpy.context.evaluated_depsgraph_get()
    meshes = [obj.evaluated_get(graph) for obj in (wood, foliage)]
    stats = dict(id=key, preset=preset, seed=seed,
                 triangles=sum(len(m.data.loop_triangles) for m in meshes),
                 cards=len(foliage.data.polygons),
                 materials=len({s.material for m in meshes for s in m.material_slots if s.material}))
    points = []
    for m in meshes:
        xyz = np.empty(len(m.data.vertices)*3, dtype='f')
        m.data.vertices.foreach_get('co', xyz)
        points.append(xyz.reshape(-1,3) @ np.array(m.matrix_world.to_3x3()).T + m.matrix_world.translation[:])
    points = np.concatenate(points)
    stats['height'] = round(float(np.ptp(points[:,2])), 1)
    print(stats, flush=True)
    (OUT/f'{key}.json').write_text(json.dumps(stats))
    return points


def render(key, points):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    if 'OPTIX' in {item[0] for item in prefs.get_device_types(bpy.context)}:
        prefs.compute_device_type = 'OPTIX'
        prefs.refresh_devices()
        for dev in prefs.devices:
            dev.use = dev.type == 'OPTIX'
        if any(dev.use for dev in prefs.devices):
            scene.cycles.device = 'GPU'
    scene.cycles.samples = 6
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 1
    scene.cycles.transparent_max_bounces = 48
    scene.render.resolution_x = scene.render.resolution_y = 600
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.world = bpy.data.worlds.new('Day')
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.72,.8,.92,1)
    bpy.ops.object.light_add(type='SUN', rotation=(.52,-.62,-.3))
    sun = bpy.context.object.data
    sun.energy, sun.angle = 3.4, .12
    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.type = 'ORTHO'
    for view, angle in enumerate([0, 40, 90]):
        a = math.radians(angle)
        direction = Vector((.6*math.cos(a), -.8*math.cos(a), math.sin(a)))
        rot = (-direction).to_track_quat('-Z','Y')
        cam.rotation_mode = 'QUATERNION'
        cam.rotation_quaternion = rot
        coords = points @ np.array(rot.to_matrix())
        cam.location = rot @ Vector((coords.max(0)+coords.min(0))/2) + direction*55
        cam.data.ortho_scale = max(np.ptp(coords, axis=0)[:2])*1.06
        scene.render.filepath = str(OUT/f'{key}-{view}.png')
        bpy.ops.render.render(write_still=True)


key = sys.argv[-1]
points = build(key)
if '--master' in sys.argv:
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/f'{key}-master.blend'), compress=True)
else:
    render(key, points)
