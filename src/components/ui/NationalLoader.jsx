import React from 'react';
import { Calendar, Phone, Monitor, UserCheck, Loader2, ArrowLeft, CheckCircle2, Circle } from 'lucide-react';

/**
 * Simple loading screen for the National Demand & Capacity tool.
 * Shows current stage, per-source progress and a cancel option.
 *
 * Props:
 *   stages - { appointments: bool, telephony: bool, oc: bool, workforce: bool }
 *            true = still loading, false = done
 *   currentStage - 'appointments' | 'telephony' | 'oc' | 'workforce' | null
 *   appointmentsProgress - 0-100 percent for appointments stage
 *   onCancel - optional callback for the cancel-and-return button
 */
const NationalLoader = ({
  stages,
  currentStage,
  appointmentsProgress = 0,
  onCancel,
}) => {
  const items = [
    { key: 'appointments', label: 'Appointments', icon: Calendar },
    { key: 'telephony', label: 'Telephony', icon: Phone },
    { key: 'oc', label: 'Online consultations', icon: Monitor },
    { key: 'workforce', label: 'Workforce', icon: UserCheck },
  ];

  const totalDone = items.filter((item) => stages[item.key] === false).length;
  const overallPercent = Math.min(
    100,
    Math.round((totalDone / items.length) * 100 + (stages.appointments ? appointmentsProgress * 0.25 : 0))
  );

  return (
    <div className="flex items-center justify-center min-h-[60vh] py-10">
      <div className="w-full max-w-md mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-7 sm:p-8" role="status">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
            <Loader2 size={18} className="animate-spin" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 leading-tight">Loading National Demand &amp; Capacity</h3>
            <p className="text-xs text-slate-500 mt-0.5">Fetching the latest NHS England data</p>
          </div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
            <span>Overall progress</span>
            <span className="font-semibold text-slate-700 tabular-nums">{overallPercent}%</span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-teal-400 transition-all duration-500 ease-out"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>

        <ul className="mt-5 space-y-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            const done = stages[item.key] === false;
            const active = currentStage === item.key && !done;
            const showAppointmentPercent = item.key === 'appointments' && active;

            return (
              <li
                key={item.key}
                className={`flex items-center justify-between py-1.5 px-2.5 rounded-md transition-colors ${
                  active ? 'bg-teal-50/70' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon size={14} className={done ? 'text-emerald-600' : active ? 'text-teal-700' : 'text-slate-400'} />
                  <span className={`text-sm ${done ? 'text-slate-700' : active ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
                    {item.label}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  {done ? (
                    <>
                      <CheckCircle2 size={14} className="text-emerald-600" />
                      <span className="text-emerald-700 font-semibold">Done</span>
                    </>
                  ) : active ? (
                    <span className="text-teal-700 font-semibold tabular-nums">
                      {showAppointmentPercent ? `${Math.round(appointmentsProgress)}%` : 'Loading...'}
                    </span>
                  ) : (
                    <>
                      <Circle size={10} className="text-slate-300" />
                      <span className="text-slate-400">Pending</span>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {onCancel && (
          <div className="mt-6 pt-4 border-t border-slate-100 flex justify-center">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors group"
            >
              <ArrowLeft size={13} className="group-hover:-translate-x-0.5 transition-transform" />
              Cancel and return to home
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default NationalLoader;
