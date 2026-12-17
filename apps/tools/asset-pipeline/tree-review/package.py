"""Package the same measured binary buffers into standalone GLBs with Blender."""
from pathlib import Path
import sys

import bpy
import numpy as np

root = Path('../data/trees/review')
for key in sys.argv[sys.argv.index('--')+1:]:
    out = (root/key).resolve()
    materials = []
    for name in ['bark','spray']:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = False
        nodes = mat.node_tree.nodes
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(out/(name+'.png')))
        shader = nodes.get('Principled BSDF')
        shader.inputs['Roughness'].default_value = .9
        mat.node_tree.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
        if name == 'spray':
            # glTF recognizes the greater-than node as an alpha mask cutoff.
            cut = nodes.new('ShaderNodeMath')
            cut.operation = 'GREATER_THAN'
            cut.inputs[1].default_value = .35
            mat.node_tree.links.new(tex.outputs['Alpha'], cut.inputs[0])
            mat.node_tree.links.new(cut.outputs[0], shader.inputs['Alpha'])
        materials.append(mat)
    for level in '01':
        for shape in ['rect','fit','fold']:
            bpy.ops.object.select_all(action='SELECT')
            bpy.ops.object.delete()
            for index, name in enumerate(['wood'+level,shape+level]):
                verts = np.fromfile(out/(name+'.vertices'),'<f4').reshape(-1,5)
                faces = np.fromfile(out/(name+'.indices'),'<u4').reshape(-1,3)
                mesh = bpy.data.meshes.new(name)
                mesh.from_pydata(verts[:,:3].tolist(), [], faces.tolist())
                mesh.uv_layers.new().uv.foreach_set('vector',verts[faces.ravel(),3:].ravel())
                mesh.materials.append(materials[index])
                bpy.context.scene.collection.objects.link(bpy.data.objects.new(name,mesh))
            bpy.ops.export_scene.gltf(filepath=str(out/(shape+level+'.glb')), export_format='GLB')
