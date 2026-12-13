/** Which racing tip the results show next: a different one each race, starting anywhere. */
let next = -1;

export function nextTip(count: number): number {
  if (count <= 0) return -1;
  next = next < 0 ? Math.floor(Math.random() * count) : (next + 1) % count;
  return next;
}
