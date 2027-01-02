// The faults of the screens' layout already known (layoutFaults.json): only new ones fail (layouts.ts).

/** A fault, as `controller setup: small: header.hd > button.back`, and where it is seen, as `es 360x640`. */
export type Faults = Record<string, string[]>;

export const nameOf = (screen: string, kind: string, where: string) => `${screen}: ${kind}: ${where}`;

/** Those found that are not listed for that size and language, and those listed that were looked for and are gone. */
export function compare(known: Faults, found: Faults, looked: (fault: string, at: string) => boolean) {
  const less = (a: Faults, b: Faults) => Object.entries(a).flatMap(([fault, ats]) => ats.filter((at) => !b[fault]?.includes(at)).map((at) => ({ fault, at })));
  return { fresh: less(found, known), gone: less(known, found).filter(({ fault, at }) => looked(fault, at)) };
}

/** The list with what was looked for put right, in order. */
export function updated(known: Faults, found: Faults, looked: (fault: string, at: string) => boolean): Faults {
  const out: Faults = {};
  for (const fault of [...new Set([...Object.keys(known), ...Object.keys(found)])].sort()) {
    const ats = [...new Set([...(known[fault] ?? []).filter((at) => !looked(fault, at)), ...(found[fault] ?? [])])].sort();
    if (ats.length) out[fault] = ats;
  }
  return out;
}
