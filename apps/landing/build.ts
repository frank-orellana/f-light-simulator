// Makes the test site's landing page: index.html in English and es/index.html in Spanish, and their style, script,
// fonts and pictures in page/, each named after its content. The layout is page.html, page.css and page.js; what they say is
// in texts/. In page.html: {{name}} is a text or a value from here, {{#if name}}…{{else}}…{{/if}} a part, and
// {{file:name}} (in page.css and hero-motion.json too) the address of a file. scripts/webTestSite.ts calls it. README.md has the rest.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { contactProblem } from './contact.ts';
import { en, type Texts } from './texts/en.ts';
import { es } from './texts/es.ts';

export interface Landing {
  /** The game's build as people read it: core version.ts, buildLabel. */
  build: string;
  date: Date;
  /** Where to write to us (contact.ts). The page is not made without a real address. */
  contact: string;
  /** What the game downloads the first time, until the first flight has begun. Not known: the page has no line about it. */
  firstDownloadMB?: number;
  /** The game has VR in a headset's browser (developer feature "vr", apps/web/devFeatures.ts). */
  vr?: boolean;
}

/** Folder of all but the pages. Its files never change under the same name, so browsers may keep them. */
export const ASSETS = 'page';

const here = import.meta.dirname, web = join(here, '../web');
const fonts = createRequire(join(web, 'package.json'));
const FONTS: Record<string, string> = {
  'barlow-400.woff2': '@fontsource/barlow/files/barlow-latin-400-normal.woff2',
  'barlow-600.woff2': '@fontsource/barlow/files/barlow-latin-600-normal.woff2',
  'barlow-condensed-700.woff2': '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2',
};

function sourceOf(name: string): string {
  if (FONTS[name]) return fonts.resolve(FONTS[name]);
  if (name.endsWith('.webp') || name.endsWith('.json')) return join(here, 'pictures', name);
  if (name.startsWith('controller-')) return join(web, 'src/assets/welcome', name);
  if (name.endsWith('.svg')) return join(web, 'public', name);
  return join(here, name);
}

/** Fills in a page: its parts first, then its texts, which may hold values themselves. */
function fill(template: string, values: Record<string, string | undefined>): string {
  const known = (name: string) => {
    if (!Object.hasOwn(values, name)) throw new Error(`The landing page has no {{${name}}}`);
    return values[name] ?? '';
  };
  return template
    .replace(/\{\{#if (\w+)\}\}(.*?)(?:\{\{else\}\}(.*?))?\{\{\/if\}\}/gs, (_, name: string, yes: string, no = '') => (known(name) ? yes : no))
    .replace(/\{\{(\w+)\}\}/g, (_, name: string) => known(name));
}

/** The year and the name in LICENSE. */
function copyright(): string {
  const [, line] = /^Copyright \(c\) (.+?)\. All rights/.exec(readFileSync(join(here, '../../LICENSE'), 'utf8')) ?? [];
  if (!line) throw new Error('LICENSE does not start with its copyright line');
  return `© ${line}`;
}

function pageOf(texts: Texts, root: string, { build, date, contact, firstDownloadMB, vr }: Landing): string {
  const time = new Intl.DateTimeFormat(texts.lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
  const size = firstDownloadMB && new Intl.NumberFormat(texts.lang, { maximumSignificantDigits: firstDownloadMB < 100 ? 2 : 3 }).format(firstDownloadMB);
  return fill(readFileSync(join(here, 'page.html'), 'utf8'), {
    ...texts,
    root,
    other: root || `${texts.otherLang}/`,
    build,
    dateTime: date.toISOString(),
    date: `${time.format(date)} UTC`,
    megabytes: size ? `~${size} MB` : undefined,
    vr: vr ? 'yes' : undefined,
    contact,
    copyright: copyright(),
  });
}

/** Writes the landing page into the site's folder. */
export function buildLanding(folder: string, landing: Landing): void {
  const problem = contactProblem(landing.contact);
  if (problem) throw new Error(problem);
  const made = new Map<string, string>();
  /** The file's name in page/, where it is written the first time. */
  const asset = (name: string): string => {
    const known = made.get(name);
    if (known) return known;
    let content: string | Buffer = readFileSync(sourceOf(name));
    if (/\.(css|json)$/.test(name)) content = withFiles(content.toString('utf8'), asset);
    const dot = name.lastIndexOf('.');
    const hashed = `${name.slice(0, dot)}-${createHash('sha256').update(content).digest('hex').slice(0, 10)}${name.slice(dot)}`;
    writeFileSync(join(folder, ASSETS, hashed), content);
    made.set(name, hashed);
    return hashed;
  };
  const withFiles = (text: string, address: (name: string) => string) => text.replace(/\{\{file:([\w.-]+)\}\}/g, (_, name: string) => address(name));

  mkdirSync(join(folder, ASSETS), { recursive: true });
  for (const [texts, root] of [[en, ''], [es, '../']] as const) {
    const at = join(folder, root && texts.lang);
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, 'index.html'), withFiles(pageOf(texts, root, landing), (name) => `${root}${ASSETS}/${asset(name)}`));
  }
}
