// "Contact me" on a bug report (platform/bugReport.ts): it may wait on the device for days, and meanwhile the player who
// ticked it may sign out, or somebody else sign in.

/**
 * Whether a report goes with the session: only while the player who ticked it (`contactFor`) is the one signed in. It does
 * not ask who is signed in for a report without the tick. undefined: no answer, so the report waits.
 */
export async function goesWithAccount(contactFor: string | undefined, signedIn: () => Promise<{ id: string } | null | undefined>): Promise<boolean | undefined> {
  if (!contactFor) return false;
  const user = await signedIn();
  return user === undefined ? undefined : user?.id === contactFor;
}
