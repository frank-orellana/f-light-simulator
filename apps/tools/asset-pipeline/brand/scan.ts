// The branding check's pieces that read no files (check.ts walks the shipped files): what of a
// file's text and name is checked, and how a find is reported.
import { findBrandTerms } from './terms.ts';
import type { AircraftSpec } from '../../../../packages/core/src/aircraft.ts';

/** The JSON chunk of a binary glTF: node, mesh, material and texture names, and its metadata. */
export function glbJson(bytes: Buffer) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'glTF') return '';
  const length = bytes.readUInt32LE(12);
  return bytes.toString('utf8', 20, 20 + length);
}

/** Each forbidden term in a file's name (where 'name') or text, as "<file>:<line>: "<term>"". */
export function brandProblems(name: string, where: 'name' | 'content', text: string): string[] {
  return findBrandTerms(text).map(({ term, index }) => {
    const line = text.slice(0, index).split('\n').length;
    return `${name}${where === 'name' ? ' (file name)' : `:${line}`}: "${term}"`;
  });
}

/** Each licensed aircraft whose licence is not on file (hasLicence: is docs/licenses/<file> there). */
export function licenceProblems(aircraft: readonly AircraftSpec[], hasLicence: (file: string) => boolean): string[] {
  const problems: string[] = [];
  for (const a of aircraft) {
    const brand = a.brand;
    if (brand?.status !== 'licensed') continue;
    if (!brand.licenseRef || !hasLicence(brand.licenseRef)) {
      problems.push(`aircraft ${a.id}: licensed, but no licence in docs/licenses/ (${brand.licenseRef ?? 'none given'})`);
    }
  }
  return problems;
}
