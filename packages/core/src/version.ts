/** What a version such as 0.2.0+2036.752fa451.dirty.a1b2c3 says (made by apps/web/version.ts): the release; the build number,
 *  higher in anything newer; the commit; and whether it had changes not committed. */
export interface VersionParts { release: string; build?: number; commit?: string; dirty: boolean }

/** Results kept from before build numbers have the commit alone: 0.2.0+752fa451. */
export function readVersion(version: string): VersionParts {
  const [release] = version.split('+');
  const [, build, commit, dirty] = /\+(?:(\d+)\.)?([0-9a-f]{7,40})(\.dirty\.\w+)?$/.exec(version) ?? [];
  return { release, ...(build && { build: Number(build) }), ...(commit && { commit }), dirty: !!dirty };
}

/** The build as people read it: 2036, or 2036* with changes not committed. */
export const buildLabel = (version: string): string => {
  const { build, dirty } = readVersion(version);
  return build ? `${build}${dirty ? '*' : ''}` : '';
};
