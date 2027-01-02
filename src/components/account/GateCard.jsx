import { Loader2, LockKeyhole } from 'lucide-react';

/** Stands in for a page, or part of one, until the person has signed in. */
export function GateCard({ title, intro, error, heading = 'h2', children }) {
  const Heading = heading;
  return (
    <section className="mx-auto my-12 max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
      <LockKeyhole size={26} className="text-teal-700" aria-hidden="true" />
      <Heading className="mb-1 mt-3 text-xl font-bold tracking-tight text-slate-900">{title}</Heading>
      <p className="mb-5 text-sm text-slate-600">{intro}</p>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      {children}
    </section>
  );
}

export const CheckingSignIn = () => (
  <p role="status" className="flex items-center justify-center gap-2 py-24 text-sm text-slate-600">
    <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Checking your sign-in…
  </p>
);
