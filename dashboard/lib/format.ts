export const fmtUsd = (v: number | null, digits = 2) => (v === null ? 'n/a' : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`);
export const fmtInt = (v: number) => v.toLocaleString('en-US');
export const fmtPct = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`);
export const fmtTokens = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));
export const shortRepo = (name: string) => name.split('/')[1] ?? name;

export function fmtDuration(sec: number | null) {
  if (sec === null) return 'n/a';
  const m = Math.floor(sec / 60);
  return m >= 1 ? `${m}m ${String(Math.round(sec % 60)).padStart(2, '0')}s` : `${Math.round(sec)}s`;
}

export function ago(ts: number, now: number) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function fmtDateTime(ts: number) {
  return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** "vertex/claude-sonnet-5@eu" becomes "claude-sonnet-5", other ids stay as they are. */
export function modelLabel(model: string | null): string {
  if (!model) return 'unknown model';
  return model.replace(/^vertex\//, '').replace(/@[\w-]+$/, '');
}
