"""Read library inventories and smoke-test installed extensions in a disposable Blender session."""
from pathlib import Path

import addon_utils
import bpy

ext = Path(bpy.utils.user_resource('EXTENSIONS'))
trees = Path('../data/trees').resolve()
for file in sorted(trees.glob('oak*.blend')) + sorted(ext.glob('*/*/**/*.blend')):
    with bpy.data.libraries.load(str(file)) as (src, dst):
        print(file.name, src.objects[:6], src.node_groups, src.images)

for module in ('blender_org.sapling_tree_gen', 'blender_org.modular_tree',
               'user_default.ceiba', 'blender_org.easy_tree'):
    name = 'bl_ext.' + module
    print(name, 'before enable', addon_utils.check(name))
    addon_utils.enable(name, default_set=False)


def test(label, action):
    try:
        print(label, action())
    except Exception as error:
        print(label, 'failed', error)


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
test('Sapling', lambda: bpy.ops.curve.tree_add(preset='black_oak', preset_pending=True))
test('Modular', lambda: bpy.ops.mtree.quick_generate(preset='OAK', seed=13, add_leaves=False))
test('Ceiba card', lambda: bpy.ops.ceiba.create_card_from_files(filepath=str(trees/'oak_sprig.png')))
from bl_ext.user_default.ceiba import geonodes_bend, geonodes_scatter, geonodes_wind

test('Ceiba bend', geonodes_bend.get_or_create_curve_bend_group)
test('Ceiba scatter', geonodes_scatter.get_or_create_scatter_node_group)
test('Ceiba wind', geonodes_wind.get_or_create_wind_node_group)
test('Easy Tree', lambda: bpy.ops.object.add_tree_tool())

