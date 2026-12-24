/** Sends a measurement to the dev server, which keeps it where every copy of the repo finds it (e2e/perfStore.ts). */
export async function sendPerf(data: object, to = 'dev-perf'): Promise<boolean> {
  try {
    const res = await fetch(to, { method: 'POST', body: JSON.stringify(data) });
    return res.ok;
  } catch {
    return false;
  }
}
