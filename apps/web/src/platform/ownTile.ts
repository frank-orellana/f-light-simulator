const OWN = __OWN_TILES__;
/**
 * Whether the game may have a tile (terrain/13/2466/3037.bin) itself: it is in the area where it has that layer's and zoom's.
 * Asking for each tile, and then the places server, was some 600 requests for nothing in one flight over Boston, each a wait on a phone.
 */
export function isOwnTile(file: string): boolean {
  const [layer, zoom, column, row] = file.split('/'), area = OWN[`${layer}/${zoom}`], x = parseInt(column, 10), y = parseInt(row, 10);
  return !!area && x >= area[0] && x <= area[1] && y >= area[2] && y <= area[3];
}
