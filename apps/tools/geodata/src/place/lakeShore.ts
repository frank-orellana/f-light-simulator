// Where a lake's outline is dry. A surveyed outline is the full lake's, and the ground was measured on a day when it
// may have been lower: Lake Mead by 40 m, so that its water was painted up the slopes round it.

/** A lake: this share of it lies within a metre of one height. A river runs down, and is none. */
const LEVEL_SHARE = 0.5;
/** Its outline is dry where the ground is this much higher, m: a little for the shore that the heights smear. */
const ABOVE = 3;
/** A body no higher than this, m, is the sea or a tidal river: it was measured at low water, and what stands dry then is under water at others. */
const TIDAL = 2;

/** Takes the dry shores of its lakes out of `wet`, n x n cells. heightAt: the ground at a cell, m; asked of wet ones alone. Tells how many went. */
export async function dryShores(wet: Uint8Array, n: number, heightAt: (i: number, j: number) => Promise<number>): Promise<number> {
  const seen = new Uint8Array(wet.length);
  let dried = 0;
  for (let from = 0; from < wet.length; from++) {
    if (!wet[from] || seen[from]) continue;
    const body = [from];
    seen[from] = 1;
    for (const at of body) {
      const i = at % n;
      for (const [to, there] of [[at - 1, i > 0], [at + 1, i < n - 1], [at - n, at >= n], [at + n, at + n < wet.length]] as const) {
        if (there && wet[to] && !seen[to]) { seen[to] = 1; body.push(to); }
      }
    }
    const heights: number[] = [], cells = new Map<number, number>();
    for (const at of body) {
      const h = await heightAt(at % n, Math.floor(at / n)), metre = Math.round(h);
      heights.push(h);
      cells.set(metre, (cells.get(metre) ?? 0) + 1);
    }
    const [level] = [...cells].reduce((most, one) => (one[1] > most[1] ? one : most));
    if (level <= TIDAL) continue;
    if ([-1, 0, 1].reduce((sum, d) => sum + (cells.get(level + d) ?? 0), 0) < body.length * LEVEL_SHARE) continue;
    body.forEach((at, k) => { if (heights[k] > level + ABOVE) { wet[at] = 0; dried++; } });
  }
  return dried;
}
