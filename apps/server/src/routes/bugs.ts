// /v1/bugs: bug reports from inside the game (packages/core/src/bugReport.ts). Anyone may send one; reading them and what
// became of them is the owner's (local dev, or the admin token): pnpm bug-reports.
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  BUG_FILE_NAMES, BUG_FILES, BUG_LIMITS, BUG_STATUSES, bugFileName, bugFileType, isBugId, validateBugReport, type BugFile, type BugStatus, type KeptBug,
} from '@f-light/core/bugReport';
import type { AppDeps } from '../app.ts';
import type { AuthInstance } from '../auth.ts';
import { apiError, isAllowedOrigin, ownerOnly, rateLimit, readJson } from '../http.ts';
import { readSession } from './auth.ts';

/** From everyone together, in a day: what a flood could fill the store with (some 8 GB at the very most). */
export const BUGS_A_DAY = 500;
const DAY = 24 * 60 * 60 * 1000;

export const bugPath = (id: string, name: BugFile, type: string) => `${id}/${bugFileName(name, type)}`;
export const bugPaths = ({ report, files }: Pick<KeptBug, 'report' | 'files'>) => files.map((f) => bugPath(report.id, f.name, f.type));

export function bugRoutes(
  { stores: { bugs, bugFiles }, now, allowRequest, allowBugs = allowRequest, allowedOrigins, ownerAccess }: AppDeps, auth: AuthInstance | undefined,
) {
  const app = new Hono();

  /** Who is signed in, for a report with "Contact me" ticked. Nobody, or no answer: the report is worth keeping without. */
  async function sender(c: Context): Promise<string | undefined> {
    const origin = c.req.header('origin');
    if (origin && !isAllowedOrigin(origin, c.req.url, allowedOrigins)) return undefined;
    try {
      return (await readSession(auth, c.req.raw.headers))?.user.id;
    } catch (err) {
      console.error(err);
      return undefined;
    }
  }

  app.post('/',
    rateLimit(allowBugs),
    bodyLimit({ maxSize: BUG_LIMITS.bytes, onError: (c) => apiError(c, 413, 'too_large') }),
    async (c) => {
      if (!bugFiles) return apiError(c, 503, 'no_storage');
      const form = await c.req.formData().catch(() => undefined), sent = form?.get('report');
      let json: unknown;
      try { json = JSON.parse(typeof sent === 'string' ? sent : ''); } catch { return apiError(c, 400, 'bad_form'); }
      const checked = validateBugReport(json);
      if (!checked.ok) return c.json({ error: 'invalid', detail: checked.error }, 400);
      const report = checked.value;
      if (await bugs.get(report.id)) return c.json({ id: report.id }); // sent again: the answer to the first was lost
      if (await bugs.countSince(now() - DAY) >= BUGS_A_DAY) return apiError(c, 429, 'too_many_today');

      const files: { name: BugFile; type: string; bytes: number; blob: Blob }[] = [];
      for (const name of BUG_FILE_NAMES) {
        const blob = form!.get(name);
        if (!blob || typeof blob === 'string') continue;
        const type = bugFileType(name, blob.type);
        if (!type || blob.size > BUG_FILES[name].bytes) return c.json({ error: 'invalid', detail: name }, 400);
        files.push({ name, type, bytes: blob.size, blob });
      }
      // The files first: a report without them would look whole.
      await Promise.all(files.map(async ({ name, type, blob }) => bugFiles.put(bugPath(report.id, name, type), new Uint8Array(await blob.arrayBuffer()), type)));
      const userId = checked.contact ? await sender(c) : undefined;
      await bugs.insert({ report, receivedAt: now(), files: files.map(({ name, type, bytes }) => ({ name, type, bytes })), userId });
      return c.json({ id: report.id }, 201);
    });

  app.use('*', ownerOnly(ownerAccess));
  app.use('*', async (c, next) => { await next(); c.header('Cache-Control', 'private, no-store'); });

  app.get('/', async (c) => {
    const status = c.req.query('status');
    if (status && !BUG_STATUSES.includes(status as BugStatus)) return apiError(c, 400, 'bad_status');
    return c.json({ bugs: await bugs.list(status as BugStatus | undefined) });
  });
  app.get('/:id', async (c) => {
    const bug = await bugs.get(c.req.param('id'));
    return bug ? c.json(bug) : apiError(c, 404, 'not_found');
  });
  app.get('/:id/:file', async (c) => {
    const bug = await bugs.get(c.req.param('id')), file = bug?.files.find((f) => f.name === c.req.param('file'));
    const bytes = bug && file && await bugFiles?.get(bugPath(bug.report.id, file.name, file.type));
    return bytes ? c.body(bytes, 200, { 'Content-Type': file.type }) : apiError(c, 404, 'not_found');
  });
  app.patch('/:id', async (c) => {
    const id = c.req.param('id'), { status, note } = ((await readJson(c)) ?? {}) as { status?: BugStatus; note?: unknown };
    if (!status || !BUG_STATUSES.includes(status) || (note !== undefined && (typeof note !== 'string' || note.length > BUG_LIMITS.description))) return apiError(c, 400, 'invalid');
    return isBugId(id) && await bugs.change(id, { status, note }) ? c.body(null, 204) : apiError(c, 404, 'not_found');
  });
  app.delete('/:id', async (c) => {
    const bug = await bugs.get(c.req.param('id'));
    if (!bug) return apiError(c, 404, 'not_found');
    await bugFiles?.remove(bugPaths(bug));
    await bugs.remove([bug.report.id]);
    return c.body(null, 204);
  });
  return app;
}
