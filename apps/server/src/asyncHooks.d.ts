// The one Node module the Worker's entry uses (nodejs_compat), declared here so that src/ gets no other Node types.
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
