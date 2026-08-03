import React from 'react';
import {
  ArrowRight, BarChart3, Activity, Users, Upload,
  AlertTriangle, Sparkles, Info, FileSpreadsheet, Heart,
} from 'lucide-react';
import logo from '../../assets/logo.png';

/**
 * Home page tile grid. One prominent "Demand & Capacity" hero tile (national
 * data), with a single row of four secondary tiles below for the local tools:
 * Triage, Follow Up Rates, GSF Report and the legacy local-upload version.
 *
 * Props:
 *   onSelectTool({ dataSource, mainTab }) — invoked when a tile is clicked
 *   disclaimerAccepted                    — bool
 *   onAcceptDisclaimer                    — () => void
 *   onLearnMore                           — () => void (opens AboutModal)
 *   onOpenTestimonial                     — () => void (opens TestimonialModal)
 */
const HomeTiles = ({
  onSelectTool,
  disclaimerAccepted,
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
      />

      {/* Secondary tiles row — local tools, all four on one row from lg up */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
              This tool supports GP practices and PCNs with demand and capacity analysis for
              decision-making. It is <strong>not intended for performance monitoring or
              management oversight</strong>.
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

const FeaturedTile = ({ onClick, disabled }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className={`group relative w-full overflow-hidden rounded-3xl text-left transition-all
      bg-gradient-to-br from-[#005EB8] via-[#0a4ec8] to-[#3730a3]
      shadow-[0_10px_40px_-10px_rgba(0,94,184,0.5)]
      ${disabled ? 'opacity-60 cursor-not-allowed' : 'hover:shadow-[0_20px_60px_-12px_rgba(0,94,184,0.6)] hover:-translate-y-0.5 active:translate-y-0'}`}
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
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 ring-1 ring-white/25 backdrop-blur-sm text-[10px] font-bold tracking-wider uppercase text-white">
              <Sparkles size={11} />
              Featured
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-400/20 ring-1 ring-emerald-300/40 text-emerald-50 text-[10px] font-bold tracking-wide uppercase">
              National data
            </span>
          </div>

          <div className="flex items-start gap-4 sm:gap-5">
            <div className="hidden sm:flex w-14 h-14 lg:w-16 lg:h-16 rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm items-center justify-center text-white flex-shrink-0">
              <BarChart3 size={28} className="lg:w-8 lg:h-8" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-white leading-tight tracking-tight">
                Demand &amp; Capacity
              </h2>
              <p className="mt-2 text-sm sm:text-base text-blue-50/90 leading-relaxed">
                Explore NHS England national datasets, benchmark any practice against peers,
                and generate AI-written analyses in seconds.
              </p>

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
            </div>
          </div>
        </div>

        {/* Right: CTA */}
        <div className="flex lg:flex-col items-center justify-end lg:justify-center gap-3 flex-shrink-0">
          <span className="lg:hidden text-sm font-semibold text-white/90">Open</span>
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white text-[#005EB8] flex items-center justify-center shadow-lg group-hover:scale-110 group-hover:rotate-3 transition-transform">
            <ArrowRight size={22} />
          </div>
          <span className="hidden lg:block text-xs font-semibold text-white/80 tracking-wide uppercase">
            Open tool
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

const SecondaryTile = ({ accent, icon: Icon, title, description, tag, onClick, disabled }) => {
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
          <Icon size={20} />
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
