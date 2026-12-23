// What changes about a place without a rebuild: its name, and the builds that bundle it (bundleIn).
// Saved in its settings, for the next build, and into a built place's place.json with its version
// counted up, as the flying area is (flyingArea.ts): the app's copy then shows as older, to release
// again, and the places index has it at once.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_TARGETS, type BuildTarget, type PlaceManifest } from './manifest.ts';
import { writePlacesIndex } from './placesIndex.ts';
import { NAME_MAX, saveSettings, type PlaceSettings } from './settings.ts';

export interface PlaceEdit {
  name?: string;
  /** Empty: online only. */
  bundleIn?: BuildTarget[];
}

/**
 * Renames the place or picks its builds (base: its settings, or what its build implied), into its
 * settings and, if built, its place.json. Throws with why it may not, and then changes nothing.
 */
export function editPlace(placesDir: string, slug: string, base: PlaceSettings, edit: PlaceEdit): { settings: PlaceSettings; manifest: PlaceManifest | null } {
  const name = edit.name?.trim();
  if (edit.name !== undefined && !(typeof edit.name === 'string' && name && name.length <= NAME_MAX)) {
    throw new Error(`A place's name: 1 to ${NAME_MAX} characters.`);
  }
  const picked = edit.bundleIn;
  if (picked !== undefined && !(Array.isArray(picked) && picked.every((t) => (BUILD_TARGETS as readonly string[]).includes(t)))) {
    throw new Error(`bundleIn: build targets (${BUILD_TARGETS.join(', ')})`);
  }
  // In the order of BUILD_TARGETS, each once, so the same choice is the same file.
  const bundleIn = picked && BUILD_TARGETS.filter((t) => picked.includes(t));
  const path = join(placesDir, slug, 'place.json');
  const manifest = /^[a-z0-9-]+$/.test(slug) && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as PlaceManifest : null;
  if (manifest && bundleIn?.length && !manifest.release.shippable) {
    throw new Error(`Only a place that may ship can be bundled: ${manifest.release.reasons.join('; ') || 'not shippable'}`);
  }
  const settings = saveSettings(slug, {
    ...(name !== undefined ? { name } : {}),
    ...(bundleIn ? { bundleIn: bundleIn.length ? bundleIn : null } : {}),
  }, base);
  if (!manifest) return { settings, manifest };
  const next: PlaceManifest = { ...manifest, ...(name !== undefined ? { name } : {}), ...(bundleIn ? { bundleIn } : {}) };
  if (JSON.stringify(next) === JSON.stringify(manifest)) return { settings, manifest };
  next.version = manifest.version + 1;
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
  writePlacesIndex(placesDir);
  return { settings, manifest: next };
}
