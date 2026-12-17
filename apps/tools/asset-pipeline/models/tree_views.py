import math
import numpy as np
from mathutils import Vector

SIDES = 6       # billboard views, every 180 / SIDES deg (a quad shows one from the front, its mirror from behind)
VIEW = 256      # px per billboard view
FRAME = 1.2     # m a billboard view covers, round (0, 0.5) in the game
GRID = 8        # impostor views per side
CELL = 64       # px per impostor view


def game_to_blender(v):
    return Vector((-v[0], -v[2], v[1]))


def view_direction(i, j):
    """The view of impostor cell (i, j), from the tree towards the camera, in the game's axes."""
    a = Vector((i / (GRID - 1), j / (GRID - 1))) * 2 - Vector((1, 1))
    px, pz = (a.x + a.y) / 2, (a.x - a.y) / 2
    return Vector((px, 1 - abs(px) - abs(pz), pz)).normalized()


def side_direction(k):
    angle = k * math.pi / SIDES
    return Vector((-math.sin(angle), -math.cos(angle), 0))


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
