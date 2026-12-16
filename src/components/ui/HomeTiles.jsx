import React, { useState } from 'react';
import {
  ArrowRight, BarChart3, Activity, Users, Upload,
  AlertTriangle, Sparkles, Info, FileSpreadsheet, Heart,
  ScanSearch, ShieldCheck, Globe2, Wrench,
} from 'lucide-react';
import logo from '../../assets/logo.png';
import { validatePracticeWebsiteInput } from '../../utils/practiceAccessClient';

/**
 * Home page tile grid. One prominent "Demand & Capacity" hero tile (national
 * data), with a single row of four secondary tiles below for the local tools:
 * Triage, Follow Up Rates, GSF Report and the legacy local-upload version.
 *
 * Props:
 *   onSelectTool({ dataSource, mainTab }) — invoked when a tile is clicked
 *   disclaimerAccepted                    — bool
 *   nationalMaintenance                   — bool; national data is offline, so
 *                                           the hero tile says so and leads to
 *                                           the maintenance splash instead
 *   onAcceptDisclaimer                    — () => void
 *   onLearnMore                           — () => void (opens AboutModal)
 *   onOpenTestimonial                     — () => void (opens TestimonialModal)
 */
const HomeTiles = ({
  onSelectTool,
  disclaimerAccepted,
  nationalMaintenance = false,
  onAcceptDisclaimer,
  onLearnMore,
  onOpenTestimonial,
}) => {
  const handleSelect = (dataSource, mainTab) => {
    if (!disclaimerAccepted) return;
    onSelectTool({ dataSource, mainTab });
  };

  return (
    <div className="relative">
      {/* Hero welcome */}
      <div className="text-center mb-8 sm:mb-10">
        <img
          src={logo}
          alt="CAIP Analytics logo"
          className="mx-auto mb-4 sm:mb-5 h-24 w-24 sm:h-28 sm:w-28 drop-shadow-sm"
        />
        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900">
          Welcome to <span className="bg-gradient-to-r from-[#005EB8] to-[#4f46e5] bg-clip-text text-transparent">CAIP&nbsp;Analytics</span>
        </h1>
        <button
          onClick={onLearnMore}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline"
        >
          <Info size={14} />
          Learn more
        </button>
        {onOpenTestimonial && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={onOpenTestimonial}
              className="inline-flex items-center gap-1.5 rounded text-xs text-slate-500 hover:text-rose-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
            >
              <Heart size={13} aria-hidden="true" />
              Has CAIP helped you? You’re welcome to share a short testimonial.
            </button>
          </div>
        )}
        <p className="mt-3 text-sm sm:text-base text-slate-500 sm:whitespace-nowrap">
          Pick the tool you'd like to use. Each one is free, browser-based, and built for general practice.
        </p>
      </div>

      {/* Featured tile: Demand & Capacity (national) */}
      <FeaturedTile
        onClick={() => handleSelect('national', 'demand-capacity')}
        disabled={!disclaimerAccepted}
        maintenance={nationalMaintenance}
      />

      <PracticeAccessHomePanel
        disabled={!disclaimerAccepted}
        onSubmit={(initialUrl) => onSelectTool({
          dataSource: 'practice-access',
          mainTab: 'inspector',
          initialUrl,
        })}
      />

      {/* Secondary tiles row — local tools, all four on one row from lg up */}
      <div className="mt-7 mb-3 flex items-center gap-3" aria-hidden="true">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
          Local analysis tools
        </span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SecondaryTile
          accent="purple"
          icon={Activity}
          title="Triage Analysis"
          description="Map demand into appointment slots and visualise where care navigation absorbs requests."
          tag="Local upload"
          onClick={() => handleSelect('local', 'triage')}
          disabled={!disclaimerAccepted}
        />
        <SecondaryTile
          accent="emerald"
          icon={Users}
          title="Follow Up Rate Analysis"
          description="See clinician follow-up patterns and identify outliers in re-attendance and continuity."
          tag="Local upload"
          onClick={() => handleSelect('local', 'followup')}
          disabled={!disclaimerAccepted}
        />
        <SecondaryTile
          accent="amber"
          icon={FileSpreadsheet}
          title="GSF Report"
          description="Stage breakdowns and indicator completion rates for your Gold Standard Framework register."
          tag="Local upload"
          onClick={() => handleSelect('local', 'gsf')}
          disabled={!disclaimerAccepted}
        />
        <SecondaryTile
          accent="slate"
          icon={Upload}
          title="Local Demand & Capacity"
          description="Upload your TPP / X-on / SystmConnect extracts for in-depth utilisation and telephony analysis."
          tag="Legacy"
          onClick={() => handleSelect('local', 'demand')}
          disabled={!disclaimerAccepted}
        />
      </div>

      {/* Disclaimer overlay */}
      {!disclaimerAccepted && (
        <div className="absolute inset-0 -m-2 bg-white/85 backdrop-blur-sm rounded-3xl flex items-center justify-center z-10">
          <div className="bg-white border border-amber-200 rounded-2xl p-6 shadow-xl max-w-md mx-4 animate-in fade-in zoom-in-95 duration-300">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-amber-100 rounded-lg flex items-center justify-center text-amber-600 flex-shrink-0">
                <AlertTriangle size={20} />
              </div>
              <h4 className="text-base font-bold text-slate-900">Before you continue</h4>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              CAIP provides improvement and planning tools for general practice. Its outputs
              are <strong>not official performance, compliance or regulatory assessments</strong>,
              and patient-identifiable information should never be entered or uploaded.
            </p>
            <button
              onClick={onAcceptDisclaimer}
              className="w-full px-4 py-2.5 rounded-lg font-semibold text-sm bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800 transition-all shadow-sm"
            >
              I understand
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ----------------------------- Featured tile ---------------------------- */

const PracticeAccessHomePanel = ({ disabled, onSubmit }) => {
  const [website, setWebsite] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (event) => {
    event.preventDefault();
    if (disabled) return;

    const validation = validatePracticeWebsiteInput(website);
    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    setError('');
    onSubmit(validation.submitted);
  };

  return (
    <section
      aria-labelledby="practice-access-home-title"
      className={`relative mt-5 overflow-hidden rounded-3xl border-2 border-cyan-200 bg-gradient-to-br from-white via-cyan-50/70 to-blue-50 shadow-sm ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-cyan-200/40 blur-3xl" />
      <div className="relative grid gap-6 p-6 sm:p-7 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-9">
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-800">
              <ScanSearch size={11} aria-hidden="true" />
              Website audit tool
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-200">
              <ShieldCheck size={11} aria-hidden="true" />
              Public pages only
            </span>
          </div>
          <div className="flex items-start gap-3.5">
            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cyan-100 text-cyan-800 sm:flex">
              <Globe2 size={23} aria-hidden="true" />
            </div>
            <div>
              <h2 id="practice-access-home-title" className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Practice Website Inspector
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Check a practice website against all 50 usability standards in NHS England’s benchmarking tool, add your own review, and compare it with your last audit.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm sm:p-5">
          <label htmlFor="practice-access-home-url" className="block text-sm font-bold text-slate-800">
            Enter your GP practice website
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="practice-access-home-url"
              type="url"
              inputMode="url"
              autoComplete="url"
              value={website}
              onChange={(event) => {
                setWebsite(event.target.value);
                if (error) setError('');
              }}
              disabled={disabled}
              aria-invalid={Boolean(error)}
              aria-describedby={`practice-access-home-help${error ? ' practice-access-home-error' : ''}`}
              placeholder="www.yourpractice.nhs.uk"
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#005EB8] focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed"
            />
            <button
              type="submit"
              disabled={disabled}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#005EB8] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#003087] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#005EB8] focus-visible:ring-offset-2 disabled:cursor-not-allowed"
            >
              Inspect website
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
          <p id="practice-access-home-help" className="mt-2 text-xs leading-relaxed text-slate-500">
            The inspector only checks publicly available website pages. It does not access clinical systems or patient information.
          </p>
          {error && (
            <p id="practice-access-home-error" role="alert" className="mt-2 text-sm font-medium text-red-700">
              {error}
            </p>
          )}
        </form>
      </div>
    </section>
  );
};

const FEATURE_PILLS = [
  { label: 'Appointments', tone: 'blue' },
  { label: 'Telephony', tone: 'cyan' },
  { label: 'Online Consultations', tone: 'indigo' },
  { label: 'Workforce', tone: 'emerald' },
  { label: 'CAIP AI Analysis', tone: 'ai' },
];

const PILL_TONES = {
  blue: 'bg-white/15 text-white ring-1 ring-white/20',
  cyan: 'bg-white/15 text-white ring-1 ring-white/20',
  indigo: 'bg-white/15 text-white ring-1 ring-white/20',
  emerald: 'bg-white/15 text-white ring-1 ring-white/20',
  ai: 'bg-gradient-to-r from-purple-400 to-amber-300 text-slate-900 font-semibold',
};

const FeaturedTile = ({ onClick, disabled, maintenance = false }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`group relative w-full overflow-hidden rounded-3xl text-left transition-all
      ${maintenance
        ? 'bg-gradient-to-br from-slate-600 via-slate-700 to-slate-800 shadow-[0_10px_40px_-12px_rgba(15,23,42,0.4)]'
        : 'bg-gradient-to-br from-[#005EB8] via-[#0a4ec8] to-[#3730a3] shadow-[0_10px_40px_-10px_rgba(0,94,184,0.5)]'}
      ${disabled
        ? 'opacity-60 cursor-not-allowed'
        : `hover:-translate-y-0.5 active:translate-y-0 ${maintenance ? 'hover:shadow-[0_20px_60px_-14px_rgba(15,23,42,0.5)]' : 'hover:shadow-[0_20px_60px_-12px_rgba(0,94,184,0.6)]'}`}`}
  >
    {/* Decorative blobs */}
    <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 bg-white/10 rounded-full blur-3xl" />
    <div className="pointer-events-none absolute -bottom-32 -left-16 w-80 h-80 bg-cyan-400/20 rounded-full blur-3xl" />
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,0.15),transparent_60%)]" />

    {/* Grid pattern overlay */}
    <div
      className="pointer-events-none absolute inset-0 opacity-[0.06]"
      style={{
        backgroundImage: 'linear-gradient(white 1px, transparent 1px), linear-gradient(to right, white 1px, transparent 1px)',
        backgroundSize: '32px 32px',
      }}
    />

    <div className="relative p-6 sm:p-8 lg:p-10">
      <div className="flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-8">
        {/* Left: content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-3">
            {maintenance ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/25 ring-1 ring-amber-300/50 backdrop-blur-sm text-[10px] font-bold tracking-wider uppercase text-amber-50">
                <Wrench size={11} />
                Under maintenance
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 ring-1 ring-white/25 backdrop-blur-sm text-[10px] font-bold tracking-wider uppercase text-white">
                <Sparkles size={11} />
                Featured
              </span>
            )}
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-400/20 ring-1 ring-emerald-300/40 text-emerald-50 text-[10px] font-bold tracking-wide uppercase">
              National data
            </span>
          </div>

          <div className="flex items-start gap-4 sm:gap-5">
            <div className="hidden sm:flex w-14 h-14 lg:w-16 lg:h-16 rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm items-center justify-center text-white flex-shrink-0">
              {maintenance
                ? <Wrench size={26} className="lg:w-7 lg:h-7" />
                : <BarChart3 size={28} className="lg:w-8 lg:h-8" />}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white leading-tight tracking-tight">
                Demand &amp; Capacity
              </h2>
              <p className={`mt-2 text-sm sm:text-base leading-relaxed ${maintenance ? 'text-slate-200/90' : 'text-blue-50/90'}`}>
                {maintenance
                  ? 'Offline while we refresh the benchmarks with the latest NHS England data release. Open for details and to be emailed when it’s back.'
                  : 'Explore NHS England national datasets, benchmark any practice against peers, and generate AI-written analyses in seconds.'}
              </p>

              {!maintenance && (
                <div className="mt-4 flex flex-wrap gap-1.5 sm:gap-2">
                  {FEATURE_PILLS.map(pill => (
                    <span
                      key={pill.label}
                      className={`inline-flex items-center text-[11px] sm:text-xs px-2.5 py-1 rounded-full backdrop-blur-sm ${PILL_TONES[pill.tone]}`}
                    >
                      {pill.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: CTA */}
        <div className="flex lg:flex-col items-center justify-end lg:justify-center gap-3 flex-shrink-0">
          <span className="lg:hidden text-sm font-semibold text-white/90">
            {maintenance ? 'Details' : 'Open'}
          </span>
          <div className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white flex items-center justify-center shadow-lg group-hover:scale-110 group-hover:rotate-3 transition-transform ${maintenance ? 'text-slate-700' : 'text-[#005EB8]'}`}>
            <ArrowRight size={22} />
          </div>
          <span className="hidden lg:block text-xs font-semibold text-white/80 tracking-wide uppercase">
            {maintenance ? 'See details' : 'Open tool'}
          </span>
        </div>
      </div>
    </div>
  </button>
);

/* ---------------------------- Secondary tile ---------------------------- */

const ACCENTS = {
  purple: {
    iconBg: 'bg-violet-100 text-violet-700',
    iconHover: 'group-hover:bg-violet-200',
    border: 'hover:border-violet-300',
    chip: 'bg-violet-50 text-violet-700 border-violet-200',
    arrow: 'text-violet-600 group-hover:bg-violet-50',
  },
  emerald: {
    iconBg: 'bg-emerald-100 text-emerald-700',
    iconHover: 'group-hover:bg-emerald-200',
    border: 'hover:border-emerald-300',
    chip: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    arrow: 'text-emerald-600 group-hover:bg-emerald-50',
  },
  amber: {
    iconBg: 'bg-amber-100 text-amber-700',
    iconHover: 'group-hover:bg-amber-200',
    border: 'hover:border-amber-300',
    chip: 'bg-amber-50 text-amber-700 border-amber-200',
    arrow: 'text-amber-600 group-hover:bg-amber-50',
  },
  slate: {
    iconBg: 'bg-slate-100 text-slate-600',
    iconHover: 'group-hover:bg-slate-200',
    border: 'hover:border-slate-300',
    chip: 'bg-amber-50 text-amber-700 border-amber-200',
    arrow: 'text-slate-600 group-hover:bg-slate-100',
  },
};

const SecondaryTile = ({ accent, icon, title, description, tag, onClick, disabled }) => {
  const a = ACCENTS[accent] || ACCENTS.slate;
  const isLegacy = tag?.toLowerCase() === 'legacy';

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`group relative flex flex-col text-left p-5 sm:p-6 rounded-2xl bg-white border-2 border-slate-200 shadow-sm transition-all
        ${disabled ? 'opacity-60 cursor-not-allowed' : `${a.border} hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0`}`}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors ${a.iconBg} ${disabled ? '' : a.iconHover}`}>
          {React.createElement(icon, { size: 20, 'aria-hidden': true })}
        </div>
        {tag && (
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase ${a.chip}`}>
            {tag}
          </span>
        )}
      </div>

      <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-500 leading-relaxed flex-1">{description}</p>

      <div className="mt-4 flex items-center justify-between">
        <span className={`text-sm font-semibold ${isLegacy ? 'text-slate-500' : 'text-slate-700'}`}>
          Open tool
        </span>
        <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${a.arrow} group-hover:translate-x-0.5`}>
          <ArrowRight size={16} />
        </div>
      </div>
    </button>
  );
};

export default HomeTiles;
