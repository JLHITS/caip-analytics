import React from 'react';
import { Bell, Mail } from 'lucide-react';
import SubscribeButton from './SubscribeButton';

/**
 * Compact home-page subscribe card. The subscribe modal handles practice
 * selection itself, so this card just opens it.
 */
const HomeSubscribeSection = () => {
  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white/90 shadow-sm">
      <div className="px-4 py-4 sm:px-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Bell size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-900">Your monthly CAIP Analysis</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              One email a month when new NHS data lands &mdash; your practice&rsquo;s CAIP Analysis, what changed
              since last month, and any platform news.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <SubscribeButton
                signupSource="home-page-section"
                label="Get the monthly CAIP Analysis"
                className="shrink-0 justify-center sm:w-auto"
              />
              <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                <Mail size={11} /> NHS email required, unsubscribe any time
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HomeSubscribeSection;
