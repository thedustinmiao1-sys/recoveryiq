/** Reaches Claude through the page that hosts the demo. There is no scripted stand-in: without Claude, cleanup is off. */
import type { Ask } from './cleanup';

interface Sample { json(prompt: string, options?: { signal?: AbortSignal }): Promise<unknown> }
type Host = { use(name: string): Promise<unknown> };

let found: Promise<Sample | null> | undefined;
/** Null in a local copy, or wherever the host does not offer Claude. */
export function findClaude(): Promise<Sample | null> {
  const host = (globalThis as { claude?: Host }).claude;
  return (found ??= host ? host.use('sample').then((s) => s as Sample | null, () => null) : Promise.resolve(null));
}
export const askWith = (sample: Sample, signal: AbortSignal): Ask => (prompt) => sample.json(prompt, { signal });

const COPY: Record<string, string> = {
  not_granted: 'Claude was not allowed to read this file, so nothing was sent. You can still match the columns yourself.',
  sampling_disabled: 'Claude is not available on this account. You can still match the columns yourself.',
  rate_limited: 'Your Claude account has reached a usage limit. Try again later, or match the columns yourself.',
  session_expired: 'Sign in to Claude again, then retry.',
  invalid_json: 'Claude’s answer could not be read. Try again.',
  prompt_too_large: 'This file has too much text for one request. Try fewer columns.',
};
export function problemText(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code) return COPY[code] ?? 'Claude could not finish. Nothing was changed. Try again.';
  return `${e instanceof Error && e.name === 'Error' ? e.message : 'Claude could not finish.'} Nothing was changed. Try again.`;
}
export const wasStopped = (e: unknown) => (e as { code?: string } | null)?.code === 'cancelled';
