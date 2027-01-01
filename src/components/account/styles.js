// Shared with the other CAIP dialogs, so accounts look like the rest of the site.
export const primaryButton = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 text-white font-bold rounded-full shadow-sm bg-[#112748] hover:bg-[#1a4068] disabled:opacity-60 disabled:cursor-wait';
export const quietButton = 'text-sm font-medium text-slate-500 hover:text-slate-800 disabled:text-slate-400';
export const fieldLabel = 'block text-sm font-semibold text-slate-700';
export const field = (invalid) => `mt-1.5 w-full rounded-lg border bg-white px-3 py-2.5 text-slate-800 outline-none focus:ring-2 disabled:bg-slate-50 ${
  invalid ? 'border-red-300 focus:ring-red-200' : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'}`;
