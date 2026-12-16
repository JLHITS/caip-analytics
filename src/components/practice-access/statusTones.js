// One colour and icon for each rating. The word is always shown as well, so
// nothing depends on telling the colours apart.
const good = { chip: 'border-emerald-200 bg-emerald-50 text-emerald-900', iconClass: 'text-emerald-600', bar: 'bg-emerald-600', icon: 'good' };
const middling = { chip: 'border-amber-200 bg-amber-50 text-amber-900', iconClass: 'text-amber-600', bar: 'bg-amber-500', icon: 'middling' };
const bad = { chip: 'border-red-200 bg-red-50 text-red-900', iconClass: 'text-red-600', bar: 'bg-red-600', icon: 'bad' };
const quiet = { chip: 'border-slate-200 bg-slate-50 text-slate-700', iconClass: 'text-slate-400', bar: 'bg-slate-300', icon: 'quiet' };

export const STATUS_TONES = Object.freeze({
  well: good,
  pass: good,
  found: good,
  adequate: middling,
  inadequate: bad,
  fail: bad,
  not_found: quiet,
  to_check: { chip: 'border-slate-300 bg-slate-100 text-slate-800', iconClass: 'text-slate-600', bar: 'bg-slate-400', icon: 'waiting' },
  not_applicable: { ...quiet, icon: 'neutral' },
});
