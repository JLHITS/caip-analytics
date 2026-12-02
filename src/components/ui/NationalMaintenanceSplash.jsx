import React from 'react';
import {
  Activity, ArrowLeft, ArrowRight, FileSpreadsheet, Globe2,
  RefreshCw, Upload, Users, Wrench,
} from 'lucide-react';
import maintenanceHero from '../../assets/maintenance-hero.png';
import SubscribeButton from './SubscribeButton';
import { NHS_EMAIL_HINT } from '../../utils/nhsEmail';

/**
 * Shown in place of the national Demand & Capacity tool while
 * SPLASH_SCREEN=enabled (see `src/utils/splashScreen.js`).
 *
 * Deliberately plain: what is happening, one way to be told when it is back,
 * and the tools that still work in the meantime.
 *
 * Props:
 *   onGoHome()                            — return to the home tiles
 *   onSelectTool({ dataSource, mainTab }) — open one of the still-live tools
 */
const NationalMaintenanceSplash = ({ onGoHome, onSelectTool }) => (
  <div className="mx-auto max-w-3xl animate-in fade-in slide-in-from-bottom-4 duration-500">
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="px-6 pt-10 pb-8 text-center sm:px-10 sm:pt-12">
        <img
          src={maintenanceHero}
          alt=""
          aria-hidden="true"
          className="mx-auto h-auto w-52 max-w-full object-contain sm:w-64"
        />

        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-800">
          <Wrench size={12} aria-hidden="true" />
          Temporarily offline
        </span>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          National Demand &amp; Capacity is being refreshed
        </h1>

        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
          We&rsquo;re rebuilding the national benchmarks against the latest NHS England data
          release. The tool is unavailable while that runs, so nothing you see is half-updated.
          It will be back on as soon as the new figures are verified.
        </p>

        <p className="mx-auto mt-3 inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-500 ring-1 ring-slate-200">
          <RefreshCw size={13} aria-hidden="true" className="shrink-0 text-slate-400" />
          Appointments, telephony, online consultations and workforce are all affected.
        </p>
      </div>

      {/* Subscribe — the one thing we want people to do from this page */}
      <div className="border-t border-slate-200 bg-gradient-to-br from-blue-50 via-indigo-50 to-white px-6 py-7 text-center sm:px-10">
        <h2 className="text-base font-bold text-slate-900">Want to know the moment it&rsquo;s live?</h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600">
          Leave your NHS email and practice and we&rsquo;ll email you your practice&rsquo;s CAIP Analysis
          as soon as the refreshed data is published, then each month after. Stop any time.
        </p>
        <div className="mt-4 flex justify-center">
          <SubscribeButton
            signupSource="national-maintenance-splash"
            label="Email me when it's back"
            className="!px-5 !py-2.5 !bg-[#005EB8] !text-white !border-[#005EB8] hover:!bg-[#003087]"
          />
        </div>
        <p className="mt-2.5 text-[11px] text-slate-500">
          {NHS_EMAIL_HINT} One-click unsubscribe in every email.
        </p>
      </div>

      {/* Still available */}
      <div className="border-t border-slate-200 px-6 py-7 sm:px-10">
        <h2 className="text-sm font-bold text-slate-900">Still available right now</h2>
        <p className="mt-1 text-sm text-slate-500">
          These tools don&rsquo;t use the national datasets, so they&rsquo;re unaffected.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <StillLiveTool
            icon={Globe2}
            title="Practice Access Inspector"
            description="Check a GP practice website for patient access routes and online services."
            onClick={() => onSelectTool({ dataSource: 'practice-access', mainTab: 'inspector' })}
          />
          <StillLiveTool
            icon={Activity}
            title="Triage Analysis"
            description="Map demand into appointment slots from your own extracts."
            onClick={() => onSelectTool({ dataSource: 'local', mainTab: 'triage' })}
          />
          <StillLiveTool
            icon={Users}
            title="Follow Up Rate Analysis"
            description="Clinician follow-up patterns and re-attendance outliers."
            onClick={() => onSelectTool({ dataSource: 'local', mainTab: 'followup' })}
          />
          <StillLiveTool
            icon={FileSpreadsheet}
            title="GSF Report"
            description="Stage breakdowns for your Gold Standard Framework register."
            onClick={() => onSelectTool({ dataSource: 'local', mainTab: 'gsf' })}
          />
          <StillLiveTool
            icon={Upload}
            title="Local Demand & Capacity"
            description="Upload your own TPP, X-on or SystmConnect extracts."
            onClick={() => onSelectTool({ dataSource: 'local', mainTab: 'demand' })}
          />
        </div>

        <button
          type="button"
          onClick={onGoHome}
          className="group mt-5 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#005EB8] focus-visible:ring-offset-2"
        >
          <ArrowLeft size={15} aria-hidden="true" className="transition-transform group-hover:-translate-x-0.5" />
          Back to all tools
        </button>
      </div>
    </section>
  </div>
);

const StillLiveTool = ({ icon, title, description, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="group flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#005EB8] focus-visible:ring-offset-2 active:translate-y-0"
  >
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition-colors group-hover:bg-blue-50 group-hover:text-[#005EB8]">
      {React.createElement(icon, { size: 17, 'aria-hidden': true })}
    </div>
    <div className="min-w-0 flex-1">
      <h3 className="text-sm font-bold leading-tight text-slate-900">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
    </div>
    <ArrowRight
      size={15}
      aria-hidden="true"
      className="mt-1 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-[#005EB8]"
    />
  </button>
);

export default NationalMaintenanceSplash;
