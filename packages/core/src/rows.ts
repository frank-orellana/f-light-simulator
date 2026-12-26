// Finding equal vertices again: by their numbers, as text keys for them took most of a model's making.

/** Numbers the different rows it is given, to a millionth, in the order they first come: equal rows, the same number. */
export class Rows {
  count = 0;
  private readonly width: number;
  private rows: Float64Array;
  /** Open addressing: a row's number and 1, or 0; at most half full. */
  private slots = new Int32Array(256);
  private readonly row: Float64Array;
  constructor(width: number) {
    this.width = width;
    this.rows = new Float64Array(128 * width);
    this.row = new Float64Array(width);
  }

  /** The row made of these lists one after another. */
  number(...lists: readonly (readonly number[])[]): number {
    const { row, width } = this;
    let n = 0;
    for (const list of lists) for (const v of list) row[n++] = Math.round(v * 1e6);
    let at = this.slotOf(row, 0);
    if (this.slots[at]) return this.slots[at] - 1;
    if (this.count * 2 >= this.slots.length) {
      this.slots = new Int32Array(this.slots.length * 2);
      const rows = new Float64Array(this.slots.length / 2 * width);
      rows.set(this.rows);
      this.rows = rows;
      for (let i = 0; i < this.count; i++) this.slots[this.slotOf(rows, i * width)] = i + 1;
      at = this.slotOf(row, 0);
    }
    this.rows.set(row, this.count * width);
    this.slots[at] = ++this.count;
    return this.count - 1;
  }

  /** The slot with the row that from holds at o, or the free one where it goes. */
  private slotOf(from: Float64Array, o: number): number {
    const { rows, slots, width } = this, last = slots.length - 1;
    let hash = 0;
    for (let k = 0; k < width; k++) hash = Math.imul(hash ^ (from[o + k] | 0), 0x9e3779b1) ^ hash >>> 15;
    for (let at = (hash ^ hash >>> 16) & last; ; at = at + 1 & last) {
      const r = (slots[at] - 1) * width;
      if (r < 0) return at;
      let k = 0;
      while (k < width && rows[r + k] === from[o + k]) k++;
      if (k === width) return at;
    }
  }
}
