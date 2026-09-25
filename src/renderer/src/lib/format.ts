export function formatMoney(minor: number, currency: string, language = 'de') {
  return new Intl.NumberFormat(language === 'de' ? 'de-DE' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(minor / 100);
}
export function formatDate(value?: string, language = 'de') {
  if (!value) return '—';
  return new Intl.DateTimeFormat(language === 'de' ? 'de-DE' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
export function pnlClass(value: number) { return value > 0 ? 'text-emerald-400' : value < 0 ? 'text-rose-400' : 'text-slate-300'; }
