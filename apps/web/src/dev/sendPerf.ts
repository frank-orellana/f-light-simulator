/** Sends a measurement to the dev server, which keeps it in apps/web/.perf (vite.config.ts). */
export async function sendPerf(data: object): Promise<boolean> {
  try {
    const res = await fetch('dev-perf', { method: 'POST', body: JSON.stringify(data) });
    return res.ok;
  } catch {
    return false;
  }
}
