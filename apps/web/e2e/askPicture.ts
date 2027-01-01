// A question about a picture, answered in words by a short-lived Claude of its own, so that the picture never enters the asker's
// context (there it is paid for again at every later step: about 30k tokens, here 5k to 10k): for pnpm shot --ask.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** Haiku, Sonnet and Opus found the same three planted faults on close-ups, and missed the same one on a whole sheet (2027-01-01). */
const MODEL = 'sonnet';
const ROLE = "You look at pictures of a flight simulator's scenery for a programmer who does not see them. Read the file named. "
  + 'Answer in at most 90 words: facts only, where in the picture, and say what you cannot tell.';
/** What was asked and what it cost, a line each. */
const LOG = join(homedir(), '.f-light/picture-questions.jsonl');

interface Answer { result?: string; is_error?: boolean; usage?: { input_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; output_tokens: number } }

/** The answer; what went wrong, in words, if there is none. */
export function askPicture(file: string, question: string): Promise<string> {
  const at = resolve(file);
  return new Promise((done) => {
    // It may only read: no settings, servers or memory of the one who asks.
    const child = spawn('claude', ['-p', '--model', MODEL, '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--tools', 'Read', '--allowedTools', 'Read',
      '--output-format', 'json', '--system-prompt', ROLE, `Read ${at}. ${question}`], { cwd: dirname(at), stdio: ['ignore', 'pipe', 'ignore'], timeout: 90_000, windowsHide: true });
    let text = '';
    child.stdout.on('data', (part) => text += part);
    child.on('error', (err) => done(`no answer: ${err.message}`));
    child.on('close', () => {
      let answer: Answer = {};
      try { answer = JSON.parse(text) as Answer; } catch { /* said below */ }
      if (!answer.result || answer.is_error) return done(`no answer: ${answer.result ?? 'the reader ended without one'}`);
      const u = answer.usage;
      mkdirSync(dirname(LOG), { recursive: true });
      appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), model: MODEL, file: at, question,
        weighted: u && Math.round(u.input_tokens + 1.25 * u.cache_creation_input_tokens + 0.1 * u.cache_read_input_tokens + 5 * u.output_tokens) })}\n`);
      done(answer.result.trim());
    });
  });
}
