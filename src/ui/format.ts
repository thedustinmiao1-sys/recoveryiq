const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const int = new Intl.NumberFormat('en-US');

export const fmtMoney = (cents: number | null | undefined, decimals = false) =>
  cents === null || cents === undefined ? '—' : (decimals ? usd2 : usd0).format(cents / 100);
export const fmtInt = (n: number) => int.format(n);
export const fmtPct = (rate: number | null) => (rate === null ? 'N/A' : `${(rate * 100).toFixed(1)}%`);
export const fmtSignedMoney = (cents: number | null) =>
  cents === null ? '—' : `${cents > 0 ? '+' : ''}${fmtMoney(cents)}`;

type DownloadsNs = { save: (r: { filename: string; data: string }) => Promise<unknown> };
type ClaudeHost = { use: (name: string) => Promise<unknown> };

/**
 * Saves a generated text file. When hosted as a Claude artifact the page runs
 * in a sandbox that blocks normal downloads, so it uses the platform's
 * downloads capability; everywhere else (npm run dev, a static host) it uses
 * an ordinary browser download.
 */
export async function downloadText(filename: string, text: string, type = 'text/csv'): Promise<void> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  if (host?.use) {
    const downloads = (await host.use('downloads')) as DownloadsNs | null;
    if (downloads) {
      try {
        await downloads.save({ filename, data: text });
      } catch (e) {
        if ((e as { code?: string })?.code !== 'declined') console.warn('Download failed', e);
      }
      return;
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
