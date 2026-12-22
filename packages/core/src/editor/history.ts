/** Keeps what an editing session went through (tracks, models), for undo and redo. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private current: T;
  private readonly limit: number;
  constructor(value: T, limit = 200) {
    this.current = value;
    this.limit = limit;
  }

  get value(): T { return this.current; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  /** What is there after an edit; an edit that changed nothing is not kept. */
  apply(next: T): T {
    if (next === this.current) return next;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = next;
    return next;
  }

  undo(): T {
    if (this.past.length) {
      this.future.push(this.current);
      this.current = this.past.pop() as T;
    }
    return this.current;
  }

  redo(): T {
    if (this.future.length) {
      this.past.push(this.current);
      this.current = this.future.pop() as T;
    }
    return this.current;
  }

  /** Starts over from this (another one loaded): no undo past it. */
  reset(value: T) {
    this.past = [];
    this.future = [];
    this.current = value;
  }
}
