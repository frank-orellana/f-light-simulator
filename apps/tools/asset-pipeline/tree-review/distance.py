"""Apply the production tree atlas padding and crop rules to the review renders."""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'models'))
from tree_views import CELL, GRID, SIDES, VIEW, bounds, cells, dilate


def pixels(name):
    image = bpy.data.images.load(str(folder/(name+'.png')))
    image.colorspace_settings.name = 'Non-Color'
    data = np.empty(image.size[0]*image.size[1]*4, 'f')
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def save(data, name, steps):
    image = bpy.data.images.new(name, data.shape[1], data.shape[0], alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(dilate(data, steps).ravel())
    image.filepath_raw = str(dest/(name+'.png'))
    image.file_format = 'PNG'
    image.save()


for key in sys.argv[sys.argv.index('--')+1:]:
    folder = Path('../data/trees/review',key).resolve()
    dest = folder/'distance'
    dest.mkdir(exist_ok=True)
    sides = pixels('billboards')
    mask = pixels('billboard-mask')
    impostor = pixels('impostor')
    normal = pixels('impostor-normal')
    assert np.array_equal(sides[...,3],mask[...,3])
    assert np.array_equal(impostor[...,3],normal[...,3])
    assert all(np.any(v[...,3]) for v in cells(impostor,CELL)+cells(sides,VIEW))
    crops = dict(billboards=[[bounds([v],3) for v in cells(sides,VIEW)]],
                 impostor=[bounds(cells(impostor,CELL),2)])
    save(np.concatenate([sides,mask]),'billboards',6)
    save(impostor,'impostor',4)
    save(normal,'impostor-normal',4)
    radius = json.loads((folder/'model.json').read_text())['radius']
    metadata = dict(kinds=[key], sides=SIDES, grid=GRID, centre=[0,.5,0],
                    radius=radius, billboardFrame=radius*2, crops=crops)
    (dest/'views.json').write_text(json.dumps(metadata,indent=2))
