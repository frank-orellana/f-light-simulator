/**
 * Square cells by their whole-number column and row: a map of maps, so a lookup allocates
 * nothing. One number made of both (ix * 65536 + iz) is past V8's small integers, so each lookup
 * with it boxed the key: 16 bytes, several times a contact, every flight step (pnpm alloc).
 */
export class Cells<T> {
  private readonly columns = new Map<number, Map<number, T>>();

  get(ix: number, iz: number): T | undefined {
    return this.columns.get(ix)?.get(iz);
  }

  set(ix: number, iz: number, value: T): void {
    let column = this.columns.get(ix);
    if (!column) this.columns.set(ix, column = new Map());
    column.set(iz, value);
  }

  delete(ix: number, iz: number): void {
    const column = this.columns.get(ix);
    if (column?.delete(iz) && !column.size) this.columns.delete(ix);
  }
}
