/** Who is using the desk. Made-up people and no real logins: the switch in the header stands in for signing in. */
export interface Person { id: string; name: string; title: string; canApprove: boolean }
export const PEOPLE: readonly Person[] = [
  { id: 'planner', name: 'Priya Nair', title: 'Recovery analyst', canApprove: false },
  { id: 'manager', name: 'Marcus Webb', title: 'Recovery manager', canApprove: true },
  { id: 'director', name: 'Elena Ford', title: 'Finance director', canApprove: true },
];
export const personOf = (id: string | undefined): Person => PEOPLE.find((p) => p.id === id) ?? PEOPLE[0];

/** Why this person cannot decide on something, or '' when they can. Nobody approves their own request. */
export function cannotApprove(userId: string, proposedBy: string | undefined): string {
  const p = personOf(userId);
  if (!p.canApprove) return `${p.name} can prepare requests but not approve them.`;
  return userId === proposedBy ? 'You sent this one, so someone else has to approve it.' : '';
}
