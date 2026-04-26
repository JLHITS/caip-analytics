import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Megaphone, Bell, ChevronLeft, ChevronRight, Sparkles, Mail } from 'lucide-react';
import { listActiveNews } from '../../utils/newsStorage';
import { loadAppointmentsData } from '../../data/dataLoader';
import { searchAppointmentPractices } from '../../utils/parseNationalAppointments';
import { getPracticeByODS } from '../../utils/pracPopUtils';
import { MONTHS_NEWEST_FIRST } from '../../assets/appt/index.js';
import PracticeLookup from './PracticeLookup';
import SubscribeButton from './SubscribeButton';

const CYCLE_INTERVAL = 8000;

/**
 * Combined "News + Subscribe" home section. Side-by-side on desktop, stacked
 * on mobile. News auto-cycles; subscribe lets users either pick a practice
 * (per-practice alerts) or subscribe to general news/updates.
 */
const HomeNewsSubscribe = () => {
  return (
    <section className="mt-10 sm:mt-12">
      <div className="flex items-center gap-2 mb-4 px-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-slate-500">
          <Sparkles size={12} className="text-amber-500" />
          Stay in the loop
        </span>
        <div className="flex-1 h-px bg-gradient-to-r from-slate-200 to-transparent" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-5">
        <NewsPanel />
        <SubscribePanel />
      </div>
    </section>
  );
};

/* ------------------------------ News panel ----------------------------- */

const NewsPanel = () => {
  const [items, setItems] = useState([]);
  const [current, setCurrent] = useState(0);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let mounted = true;
    listActiveNews()
      .then(data => { if (mounted) { setItems(data); setLoading(false); } })
      .catch(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (items.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setCurrent(prev => (prev + 1) % items.length);
    }, CYCLE_INTERVAL);
    return () => clearInterval(timer);
  }, [items.length, paused]);

  const goTo = useCallback((i) => setCurrent(i), []);
  const next = useCallback(() => setCurrent(c => (c + 1) % Math.max(items.length, 1)), [items.length]);
  const prev = useCallback(() => setCurrent(c => (c - 1 + Math.max(items.length, 1)) % Math.max(items.length, 1)), [items.length]);

  if (loading) {
    return (
      <div className="lg:col-span-3 rounded-3xl border border-slate-200 bg-white p-6 animate-pulse">
        <div className="h-4 w-24 bg-slate-200 rounded mb-3" />
        <div className="h-5 w-3/4 bg-slate-200 rounded mb-2" />
        <div className="h-4 w-full bg-slate-200 rounded" />
      </div>
    );
  }

  if (items.length === 0) {
    // Empty state — keep section visible but lower-key
    return (
      <div className="lg:col-span-3 relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 sm:p-7">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <Megaphone size={18} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">News & updates</h3>
            <p className="text-xs text-slate-500 mt-0.5">No platform updates right now &mdash; subscribe to get them when they land.</p>
          </div>
        </div>
      </div>
    );
  }

  const item = items[current];

  return (
    <div
      className="lg:col-span-3 relative overflow-hidden rounded-3xl border border-amber-200/70 bg-gradient-to-br from-amber-50 via-yellow-50 to-orange-50 shadow-sm hover:shadow-md transition-shadow"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Decorative corner */}
      <div className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 bg-gradient-to-bl from-amber-200/40 to-transparent rounded-full blur-2xl" />
      <div className="pointer-events-none absolute -bottom-16 -left-12 w-44 h-44 bg-gradient-to-tr from-orange-200/30 to-transparent rounded-full blur-2xl" />

      <div className="relative p-5 sm:p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-200/70 ring-1 ring-amber-300/50 text-amber-800 flex items-center justify-center">
              <Megaphone size={17} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-amber-950 leading-tight">News &amp; updates</h3>
              <p className="text-[11px] text-amber-800/70 leading-tight">
                {items.length > 1 ? `${current + 1} of ${items.length}` : 'Latest from the team'}
              </p>
            </div>
          </div>

          {items.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                onClick={prev}
                aria-label="Previous"
                className="w-8 h-8 rounded-full bg-white/70 hover:bg-white text-amber-800 flex items-center justify-center transition-colors ring-1 ring-amber-200/60"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                onClick={next}
                aria-label="Next"
                className="w-8 h-8 rounded-full bg-white/70 hover:bg-white text-amber-800 flex items-center justify-center transition-colors ring-1 ring-amber-200/60"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {/* Content with crossfade */}
        <div key={item.id || current} className="animate-in fade-in duration-300">
          <h4 className="text-base sm:text-lg font-bold text-amber-950 leading-snug">{item.headline}</h4>
          <p className="mt-1.5 text-sm text-amber-900/80 leading-relaxed">{item.body}</p>
        </div>

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between gap-3">
          {items.length > 1 ? (
            <div className="flex items-center gap-1.5">
              {items.map((_, i) => (
                <button
                  key={i}
                  onClick={() => goTo(i)}
                  aria-label={`News ${i + 1}`}
                  className={`rounded-full transition-all ${
                    i === current ? 'w-6 h-1.5 bg-amber-600' : 'w-1.5 h-1.5 bg-amber-400/60 hover:bg-amber-500'
                  }`}
                />
              ))}
            </div>
          ) : <span />}

          <SubscribeButton
            scope="news"
            signupSource="home-news-panel"
            variant="link"
            label="Get these by email"
            className="!text-amber-900 hover:!text-amber-950"
          />
        </div>
      </div>
    </div>
  );
};

/* --------------------------- Subscribe panel --------------------------- */

const SubscribePanel = () => {
  const [selectedPractice, setSelectedPractice] = useState(null);
  const [mode, setMode] = useState('practice'); // 'practice' | 'general'
  const latestApptRef = useRef(null);
  const latestApptPromiseRef = useRef(null);

  const getLatestApptMonth = useCallback(async () => {
    if (latestApptRef.current) return latestApptRef.current;
    if (!latestApptPromiseRef.current) {
      latestApptPromiseRef.current = loadAppointmentsData()
        .then((data) => {
          if (!data) return null;
          const month =
            MONTHS_NEWEST_FIRST.find((m) => data?.[m]?.practices?.length) ||
            data?.metadata?.months?.find((m) => data?.[m]?.practices?.length) ||
            Object.keys(data).find((k) => k !== 'metadata' && data?.[k]?.practices?.length) ||
            null;
          latestApptRef.current = month ? data[month] : null;
          return latestApptRef.current;
        })
        .finally(() => { latestApptPromiseRef.current = null; });
    }
    return latestApptPromiseRef.current;
  }, []);

  const searchHomePractices = useCallback(async (query, limit = 20) => {
    const latest = await getLatestApptMonth();
    if (!latest?.practices?.length) return [];
    return searchAppointmentPractices(latest, query, limit).map((p) => {
      const pop = getPracticeByODS(p.odsCode);
      return {
        odsCode: p.odsCode,
        practiceName: p.gpName,
        pcnName: p.pcnName || '',
        icbName: p.subICBName || p.icbName || '',
        postcode: pop?.postcode || '',
        population: pop?.population ?? p.listSize ?? null,
      };
    });
  }, [getLatestApptMonth]);

  const handleSelectPractice = useCallback((p) => {
    setSelectedPractice({
      odsCode: p.odsCode,
      practiceName: p.practiceName || p.gpName || p.odsCode,
      pcnName: p.pcnName || '',
      icbName: p.icbName || '',
      postcode: p.postcode || '',
      population: p.population ?? null,
    });
  }, []);

  return (
    <div className="lg:col-span-2 relative overflow-hidden rounded-3xl border border-blue-200/70 bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 shadow-sm hover:shadow-md transition-shadow">
      <div className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 bg-gradient-to-bl from-blue-300/30 to-transparent rounded-full blur-3xl" />
      <div className="pointer-events-none absolute -bottom-20 -left-16 w-48 h-48 bg-gradient-to-tr from-purple-300/30 to-transparent rounded-full blur-3xl" />

      <div className="relative p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-9 h-9 rounded-xl bg-blue-200/60 ring-1 ring-blue-300/50 text-blue-800 flex items-center justify-center">
            <Bell size={17} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 leading-tight">Email subscriptions</h3>
            <p className="text-[11px] text-slate-600 leading-tight">Get notified when new data is published</p>
          </div>
        </div>

        {/* Mode toggle */}
        <div className="bg-white/60 backdrop-blur-sm rounded-xl p-1 ring-1 ring-blue-200/60 flex mb-4">
          <button
            onClick={() => setMode('practice')}
            className={`flex-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              mode === 'practice'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            For a practice
          </button>
          <button
            onClick={() => setMode('general')}
            className={`flex-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              mode === 'general'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            News & releases
          </button>
        </div>

        {mode === 'practice' ? (
          <>
            <PracticeLookup
              onSelect={handleSelectPractice}
              searchFn={searchHomePractices}
              showLabel={false}
              searchDescription={null}
              helperText={null}
              placeholder="Search practice, ODS code, postcode..."
            />

            {selectedPractice ? (
              <div className="mt-3 rounded-xl bg-white/80 backdrop-blur-sm ring-1 ring-blue-200/60 p-3">
                <div className="min-w-0 mb-3">
                  <p className="truncate text-sm font-bold text-slate-900">{selectedPractice.practiceName}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {selectedPractice.odsCode}
                    {selectedPractice.postcode ? ` · ${selectedPractice.postcode}` : ''}
                    {selectedPractice.population ? ` · ${selectedPractice.population.toLocaleString()} pts` : ''}
                  </p>
                  {(selectedPractice.pcnName || selectedPractice.icbName) && (
                    <p className="truncate text-[11px] text-slate-400 mt-0.5">
                      {[selectedPractice.pcnName, selectedPractice.icbName].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <SubscribeButton
                  scope="practice"
                  odsCode={selectedPractice.odsCode}
                  practiceName={selectedPractice.practiceName}
                  signupSource="home-news-subscribe"
                  label="Subscribe to this practice"
                  className="w-full justify-center"
                />
              </div>
            ) : (
              <p className="mt-3 text-[11px] text-slate-500 leading-relaxed flex items-start gap-1.5">
                <Mail size={12} className="mt-0.5 shrink-0 text-slate-400" />
                We'll email you when new monthly data is released for that practice &mdash; with an optional one-tap AI analysis link.
              </p>
            )}
          </>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-600 leading-relaxed">
              One email when new monthly NHS datasets land or we ship a platform update. Unsubscribe with one click.
            </p>
            <SubscribeButton
              scope="news"
              signupSource="home-news-subscribe"
              label="Subscribe by email"
              className="w-full justify-center"
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default HomeNewsSubscribe;
