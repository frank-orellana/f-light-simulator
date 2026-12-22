# Renders a small picture of a built model for the start menu (the next and previous
# aircraft beside the turntable): seen from ahead and to the left, a little above, on a
# transparent background. Run through build.ts:
#
#   blender --background --factory-startup --python thumb.py -- model.glb out.png
import bpy, math, sys
from mathutils import Vector

glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
for o in [o for o in bpy.data.objects if o.name.startswith('cockpit_')]:
    bpy.data.objects.remove(o)  # seen from the seat only
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
low = Vector(min(c[i] for c in corners) for i in range(3))
high = Vector(max(c[i] for c in corners) for i in range(3))
centre, size = (low + high) / 2, (high - low).length

scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x, scene.render.resolution_y = 256, 168
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
world = bpy.data.worlds.new('sky')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.6, 0.7, 0.8, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1
scene.world = world
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3
sun.rotation_euler = (math.radians(40), math.radians(15), math.radians(30))
scene.collection.objects.link(sun)

# Blender's axes after the import: z up, the nose along -y. Ahead and to the left, above,
# far enough back for the whole model to fit the frame.
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.lens = 50
scene.collection.objects.link(cam)
scene.camera = cam
look = Vector((0.75, -1, 0.55)).normalized()
cam.location = centre + look * size * 1.4
cam.data.clip_start = size / 100
cam.data.clip_end = size * 10
cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print('THUMB', out)
