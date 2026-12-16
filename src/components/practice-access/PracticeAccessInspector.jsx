import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Globe2,
  Info,
  Loader2,
  LockKeyhole,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import Card from '../ui/Card';
import InspectionProgress from './InspectionProgress';
import InspectionReport from './InspectionReport';
import SavedAudits from './SavedAudits';
import {
  inspectPracticeWebsite,
  validateOdsCode,
  validatePracticeWebsiteInput,
  validateSelfVerification,
} from '../../utils/practiceAccessClient';
import { LOCAL_TOOL_IDS, trackLocalToolEvent } from '../../utils/localToolAnalytics';
import {
  PRACTICE_ACCESS_EVENT_TYPES,
  trackPracticeAccessEvent,
} from '../../utils/practiceAccessAnalytics';
import { createAudit, parseAuditFile, rateCriterion, reviewAfter } from '../../utils/practiceWebsite/review';
import { earlierAudits, loadSavedAudit, saveAudit } from '../../utils/practiceWebsite/savedAudits';

const STARTING_STAGE = Object.freeze({
  id: 'starting',
  label: 'Starting inspection',
  message: 'Connecting securely to the inspection service.',
  status: 'current',
});

const stageId = (stage) => {
  const explicit = String(stage?.id || '').trim();
  if (explicit) return explicit;
  const fromLabel = String(stage?.label || 'inspection-stage')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return fromLabel || `stage-${Date.now()}`;
};

const mergeProgressStage = (previous, incoming) => {
  const id = stageId(incoming);
  const nextStage = {
    id,
    label: String(incoming?.label || 'Inspection step'),
    message: String(incoming?.message || ''),
    ...(incoming?.completed !== undefined ? { completed: incoming.completed } : {}),
    ...(incoming?.total !== undefined ? { total: incoming.total } : {}),
    status: 'current',
  };
  const existingIndex = previous.findIndex((stage) => stage.id === id);
  const settled = previous.map((stage) => (
    stage.status === 'current' && stage.id !== id ? { ...stage, status: 'done' } : stage
  ));

  if (existingIndex === -1) return [...settled, nextStage];
  return settled.map((stage, index) => (index === existingIndex ? { ...stage, ...nextStage } : stage));
};

const isValidationFailure = (report) => (
  report?.status === 'validation_failed'
  || String(report?.validation?.state || '').toLowerCase() === 'unable'
);

function InspectorForm({
  url,
  onUrlChange,
  onSubmit,
  urlError,
  inputRef,
  submitting = false,
}) {
  const errorId = urlError ? 'practice-access-url-error' : undefined;
  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="practice-access-url" className="block text-sm font-bold text-slate-800">
        Enter your GP practice website
      </label>
      <p id="practice-access-url-help" className="mt-1 text-sm text-slate-500">
        You can enter a full web address or just the domain, for example examplemedicalpractice.nhs.uk.
      </p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <div className="min-w-0 flex-1">
          <div className="relative">
            <Globe2 size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              ref={inputRef}
              id="practice-access-url"
              type="text"
              inputMode="url"
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck="false"
              value={url}
              onChange={(event) => onUrlChange(event.target.value)}
              aria-invalid={Boolean(urlError)}
              aria-describedby={['practice-access-url-help', errorId].filter(Boolean).join(' ')}
              placeholder="www.yourpractice.nhs.uk"
              disabled={submitting}
              className={`w-full rounded-xl border bg-white py-3 pl-10 pr-4 text-base text-slate-900 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:cursor-wait disabled:bg-slate-50 ${
                urlError
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/25'
                  : 'border-slate-300 focus:border-blue-500 focus:ring-blue-500/25'
              }`}
            />
          </div>
          {urlError && <p id={errorId} className="mt-1.5 text-sm font-medium text-red-700" role="alert">{urlError}</p>}
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#005EB8] px-5 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#003087] disabled:cursor-wait disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          {submitting ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <ScanSearch size={18} aria-hidden="true" />}
          Inspect website
        </button>
      </div>
    </form>
  );
}

function SelfVerification({
  practiceName,
  onPracticeNameChange,
  confirmed,
  onConfirmedChange,
  error,
  onSubmit,
}) {
  const errorId = error ? 'practice-access-self-verify-error' : undefined;
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-bold text-slate-900">
        <UserCheck size={17} className="text-slate-500" aria-hidden="true" /> Confirm it yourself and run the inspection
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-500">
        If you know this is your practice website, confirm it below and the inspection will run. The report will be
        marked as self-verified rather than matched to NHS organisation data.
      </p>
      <form onSubmit={onSubmit} className="mt-4 space-y-4" noValidate>
        <div>
          <label htmlFor="practice-access-self-name" className="block text-sm font-semibold text-slate-700">
            Practice name
          </label>
          <input
            id="practice-access-self-name"
            type="text"
            value={practiceName}
            onChange={(event) => onPracticeNameChange(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={errorId}
            placeholder="e.g. Example Medical Practice"
            maxLength={160}
            className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
          />
        </div>
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => onConfirmedChange(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-400 text-[#005EB8] focus:ring-2 focus:ring-blue-500/40"
          />
          <span>
            I confirm this is the official public website of the NHS GP practice named above, and that I work at or
            represent that practice.
          </span>
        </label>
        {error && <p id={errorId} className="text-sm font-medium text-red-700" role="alert">{error}</p>}
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <Info size={17} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-slate-600">
            To prevent misuse of this tool, self-verified inspections are recorded for CAIP administrators with the
            practice name you enter, the website address, the date and time, and the IP address of this request.
          </p>
        </div>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-700 focus-visible:ring-offset-2"
        >
          <UserCheck size={16} aria-hidden="true" /> Self-verify and run the inspection
        </button>
      </form>
    </Card>
  );
}

function ValidationFailure({
  report,
  odsCode,
  onOdsCodeChange,
  odsError,
  onRetry,
  onEditWebsite,
  selfVerification,
}) {
  const validation = report?.validation || {};
  const evidence = Array.isArray(validation.evidence) ? validation.evidence : [];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="border-2 border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertCircle size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900">We could not confidently match this website to an active NHS GP practice.</h1>
            {validation.reason && <p className="mt-2 text-sm leading-relaxed text-slate-600">{validation.reason}</p>}
            {evidence.length > 0 && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-white/80 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-800">What the validator found</p>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {evidence.map((item, index) => <li key={`${String(item)}-${index}`} className="flex gap-2"><span aria-hidden="true">•</span><span>{typeof item === 'string' ? item : JSON.stringify(item)}</span></li>)}
                </ul>
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-bold text-slate-900">Try an ODS code</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">
          Enter the practice’s ODS code. We will validate the code against organisation data and compare it with the submitted website.
        </p>
        <form onSubmit={onRetry} className="mt-4" noValidate>
          <label htmlFor="practice-access-ods-code" className="block text-sm font-semibold text-slate-700">Practice ODS code</label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id="practice-access-ods-code"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              value={odsCode}
              onChange={(event) => onOdsCodeChange(event.target.value.toUpperCase())}
              aria-invalid={Boolean(odsError)}
              aria-describedby={odsError ? 'practice-access-ods-error' : undefined}
              placeholder="e.g. A81001"
              maxLength={10}
              className={`min-h-11 flex-1 rounded-xl border bg-white px-3.5 py-2.5 font-mono text-base uppercase tracking-wide text-slate-900 focus:outline-none focus:ring-2 ${
                odsError
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/25'
                  : 'border-slate-300 focus:border-blue-500 focus:ring-blue-500/25'
              }`}
            />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#005EB8] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#003087] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              <RotateCcw size={16} aria-hidden="true" /> Try again with ODS code
            </button>
          </div>
          {odsError && <p id="practice-access-ods-error" className="mt-1.5 text-sm font-medium text-red-700" role="alert">{odsError}</p>}
        </form>
        <div className="mt-4 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onEditWebsite}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <ArrowLeft size={15} aria-hidden="true" /> Check the website address
          </button>
        </div>
      </Card>

      {validation.canSelfVerify !== false && <SelfVerification {...selfVerification} />}
    </div>
  );
}

function InspectionError({ error, onRetry, onEditWebsite }) {
  return (
    <div className="mx-auto max-w-2xl">
      <Card className="border-2 border-red-200 bg-red-50/60 p-5 sm:p-6" role="alert">
        <div className="flex items-start gap-3">
          <AlertCircle size={22} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <h1 className="text-xl font-bold text-red-950">The inspection could not be completed</h1>
            <p className="mt-2 text-sm leading-relaxed text-red-900">{error?.message || 'Please try again.'}</p>
            {error?.code && <p className="mt-2 text-xs text-red-700">Reference: {error.code}</p>}
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
              >
                <RotateCcw size={16} aria-hidden="true" /> Retry inspection
              </button>
              <button
                type="button"
                onClick={onEditWebsite}
                className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2"
              >
                Change website address
              </button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

/**
 * Public tool surface. Supplying `initialUrl` starts an inspection immediately;
 * omit it to show the website form. All outbound work is delegated to the
 * server API, and the active request is aborted when this component unmounts.
 */
export default function PracticeAccessInspector({ initialUrl = '', onInitialUrlConsumed, onExit }) {
  const [url, setUrl] = useState(() => String(initialUrl || '').trim());
  const [odsCode, setOdsCode] = useState('');
  const [urlError, setUrlError] = useState('');
  const [odsError, setOdsError] = useState('');
  const [selfPracticeName, setSelfPracticeName] = useState('');
  const [selfConfirmed, setSelfConfirmed] = useState(false);
  const [selfError, setSelfError] = useState('');
  const [requestError, setRequestError] = useState(null);
  const [notice, setNotice] = useState('');
  // Only a site that could not be matched to a practice. Everything else is an audit.
  const [report, setReport] = useState(null);
  const [audit, setAudit] = useState(null);
  const [previous, setPrevious] = useState(null);
  const [saveProblem, setSaveProblem] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [progressStages, setProgressStages] = useState([]);

  const controllerRef = useRef(null);
  const requestGenerationRef = useRef(0);
  const urlInputRef = useRef(null);
  const resultRef = useRef(null);
  const toolOpenedTrackedRef = useRef(false);
  const activeInspectionRef = useRef(null);

  useEffect(() => {
    if (toolOpenedTrackedRef.current) return;
    toolOpenedTrackedRef.current = true;
    void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.TOOL_OPENED, {
      source: String(initialUrl || '').trim() ? 'submitted_from_home' : 'direct',
    });
  }, [initialUrl]);

  const showAudit = useCallback((next, earlier) => {
    setPrevious(earlier === undefined ? loadSavedAudit(earlierAudits(next.report)[0]?.id) : earlier);
    setAudit(next);
  }, []);

  // Saving on every change means nothing is lost if the tab is closed.
  useEffect(() => {
    if (!audit) return;
    const { saved, reason } = saveAudit(audit);
    setSaveProblem(saved ? '' : reason === 'full'
      ? 'Not saved: this browser’s storage is full. Export an audit file, or delete older audits.'
      : 'Not saved: this browser does not allow storage. Export an audit file to keep your work.');
  }, [audit]);

  const changeReview = useCallback((change) => setAudit((current) => (
    current ? { ...current, review: change(current.review) } : current
  )), []);
  const rate = useCallback((id, change) => changeReview((review) => rateCriterion(review, id, change)), [changeReview]);

  const executeInspection = useCallback(async (rawUrl, rawOdsCode = '', rawSelfVerification = null, { fresh = false } = {}) => {
    const urlValidation = validatePracticeWebsiteInput(rawUrl);
    if (!urlValidation.valid) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.VALIDATION_FAILED, {
        source: 'client_url',
        errorCode: 'invalid_website_url',
      });
      setUrlError(urlValidation.error);
      window.setTimeout(() => urlInputRef.current?.focus(), 0);
      return;
    }

    const odsValidation = validateOdsCode(rawOdsCode);
    if (!odsValidation.valid) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.VALIDATION_FAILED, {
        source: 'client_ods',
        errorCode: 'invalid_ods_code',
      });
      setOdsError(odsValidation.error);
      return;
    }

    const selfValidation = validateSelfVerification(rawSelfVerification);
    if (!selfValidation.valid) {
      setSelfError(selfValidation.error);
      return;
    }

    controllerRef.current?.abort('A newer inspection was started');
    const controller = new AbortController();
    controllerRef.current = controller;
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;
    const startedAt = Date.now();
    activeInspectionRef.current = { generation, startedAt };

    let submittedDomain = '';
    try {
      submittedDomain = new URL(urlValidation.normalizedForDisplay).hostname;
    } catch {
      submittedDomain = '';
    }
    void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.INSPECTION_STARTED, {
      domain: submittedDomain,
      source: selfValidation.selfVerification
        ? 'self_verification'
        : fresh ? 'reaudit' : (odsValidation.odsCode ? 'ods_code' : 'website'),
    });
    if (selfValidation.selfVerification) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.SELF_VERIFICATION_USED, {
        domain: submittedDomain,
        practiceName: selfValidation.selfVerification.practiceName,
        odsCode: selfValidation.selfVerification.odsCode || '',
      });
    }

    setUrlError('');
    setOdsError('');
    setSelfError('');
    setRequestError(null);
    setNotice('');
    setReport(null);
    setAudit(null);
    setPrevious(null);
    setProgressStages([{ ...STARTING_STAGE }]);
    setIsRunning(true);

    try {
      const nextReport = await inspectPracticeWebsite({
        url: urlValidation.submitted,
        odsCode: odsValidation.odsCode,
        selfVerification: selfValidation.selfVerification,
        fresh,
        signal: controller.signal,
        onProgress: (stage) => {
          if (requestGenerationRef.current !== generation || controller.signal.aborted) return;
          setProgressStages((previous) => mergeProgressStage(previous, stage));
        },
      });

      if (requestGenerationRef.current !== generation || controller.signal.aborted) return;
      if (isValidationFailure(nextReport)) setReport(nextReport);
      else {
        // A recent result can be served twice, so keep any review already made of it.
        const saved = loadSavedAudit(nextReport.inspectionId);
        const earlier = loadSavedAudit(earlierAudits(nextReport)[0]?.id);
        showAudit(saved ? { ...saved, report: nextReport } : createAudit(nextReport, reviewAfter(earlier)), earlier);
      }
      if (nextReport?.normalizedUrl) setUrl(nextReport.normalizedUrl);

      const completionStatus = String(nextReport?.status || '').trim().toLowerCase();
      const durationSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1_000));
      void trackPracticeAccessEvent(
        isValidationFailure(nextReport)
          ? PRACTICE_ACCESS_EVENT_TYPES.VALIDATION_FAILED
          : PRACTICE_ACCESS_EVENT_TYPES.INSPECTION_COMPLETED,
        {
          report: nextReport,
          durationSeconds,
          ...(isValidationFailure(nextReport) ? { errorCode: 'practice_not_verified' } : {}),
        },
      );
      if (completionStatus === 'complete' || completionStatus === 'partial') {
        trackLocalToolEvent({
          tool: LOCAL_TOOL_IDS.PRACTICE_ACCESS,
          action: 'analysis_completed',
          eventName: 'practice_access_analysis_completed',
          surface: 'main',
          source: nextReport?.cached ? 'cache' : 'live',
          params: { type: completionStatus },
        });
      }
    } catch (error) {
      if (requestGenerationRef.current !== generation || controller.signal.aborted || error?.name === 'AbortError') return;
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.INSPECTION_FAILED, {
        domain: submittedDomain,
        errorCode: String(error?.code || 'inspection_failed').toLowerCase().replace(/[^a-z0-9_-]+/g, '_'),
        durationSeconds: Math.max(0, Math.round((Date.now() - startedAt) / 1_000)),
      });
      setRequestError({
        message: error?.message || 'The inspection could not be completed. Please try again.',
        code: error?.code || '',
        retry: () => void executeInspection(rawUrl, rawOdsCode, rawSelfVerification, { fresh }),
      });
    } finally {
      if (requestGenerationRef.current === generation) {
        setIsRunning(false);
        controllerRef.current = null;
        activeInspectionRef.current = null;
      }
    }
  }, [showAudit]);

  useEffect(() => () => {
    const active = activeInspectionRef.current;
    if (active) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.INSPECTION_CANCELLED, {
        source: 'navigation',
        durationSeconds: Math.max(0, Math.round((Date.now() - active.startedAt) / 1_000)),
      });
    }
    activeInspectionRef.current = null;
    requestGenerationRef.current += 1;
    controllerRef.current?.abort('Practice Website Inspector unmounted');
  }, []);

  useEffect(() => {
    const suppliedUrl = String(initialUrl || '').trim();
    if (!suppliedUrl) return undefined;
    setUrl(suppliedUrl);
    // StrictMode runs effect setup/cleanup twice in development. Deferring the
    // request lets the first cleanup cancel its timer before any rate-limited
    // inspection starts; only the settled setup reaches the API.
    const timer = window.setTimeout(() => {
      void executeInspection(suppliedUrl, '');
      onInitialUrlConsumed?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialUrl, executeInspection, onInitialUrlConsumed]);

  const auditId = audit?.id;
  useEffect(() => {
    // Move assistive-technology focus to the result without scrolling the
    // report under CAIP's sticky header.
    if (report || auditId) {
      resultRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [report, auditId]);

  const cancelInspection = () => {
    const active = activeInspectionRef.current;
    if (active) {
      void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.INSPECTION_CANCELLED, {
        source: 'user',
        durationSeconds: Math.max(0, Math.round((Date.now() - active.startedAt) / 1_000)),
      });
    }
    activeInspectionRef.current = null;
    requestGenerationRef.current += 1;
    controllerRef.current?.abort('Inspection cancelled by user');
    controllerRef.current = null;
    setIsRunning(false);
    setProgressStages([]);
    setNotice('Inspection cancelled. You can edit the address and try again.');
  };

  const resetToForm = ({ clearUrl = false } = {}) => {
    requestGenerationRef.current += 1;
    controllerRef.current?.abort('Inspection reset');
    controllerRef.current = null;
    setIsRunning(false);
    setReport(null);
    setAudit(null);
    setPrevious(null);
    setRequestError(null);
    setProgressStages([]);
    setOdsCode('');
    setOdsError('');
    setUrlError('');
    setSelfPracticeName('');
    setSelfConfirmed(false);
    setSelfError('');
    setNotice('');
    if (clearUrl) setUrl('');
    window.setTimeout(() => urlInputRef.current?.focus(), 0);
  };

  const handleExit = () => {
    cancelInspection();
    onExit?.();
  };

  const auditReport = audit?.report;
  const handleReportExport = useCallback((exportFormat) => {
    void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.EXPORT_USED, {
      report: auditReport,
      exportFormat,
    });
    trackLocalToolEvent({
      tool: LOCAL_TOOL_IDS.PRACTICE_ACCESS,
      action: 'report_exported',
      eventName: 'practice_access_report_exported',
      surface: 'main',
      source: auditReport?.cached ? 'cache' : 'live',
      params: {
        type: exportFormat,
        export_format: exportFormat,
      },
    });
  }, [auditReport]);

  const checkAgain = (website, code = '') => void executeInspection(website, code, null, { fresh: true });

  if (isRunning) {
    return <InspectionProgress stages={progressStages} onCancel={cancelInspection} onExit={onExit ? handleExit : undefined} />;
  }

  if (report) {
    return (
      <div ref={resultRef} tabIndex="-1" role="region" aria-label="Practice validation result" className="focus:outline-none">
        <ValidationFailure
          report={report}
          odsCode={odsCode}
          onOdsCodeChange={(value) => { setOdsCode(value); setOdsError(''); }}
          odsError={odsError}
          onRetry={(event) => {
            event.preventDefault();
            const validation = validateOdsCode(odsCode);
            if (!validation.valid || !validation.odsCode) {
              setOdsError(validation.error || 'Enter the practice ODS code.');
              return;
            }
            void executeInspection(report.submittedUrl || url, validation.odsCode);
          }}
          onEditWebsite={() => resetToForm({ clearUrl: false })}
          selfVerification={{
            practiceName: selfPracticeName,
            onPracticeNameChange: (value) => { setSelfPracticeName(value); setSelfError(''); },
            confirmed: selfConfirmed,
            onConfirmedChange: (value) => { setSelfConfirmed(value); setSelfError(''); },
            error: selfError,
            onSubmit: (event) => {
              event.preventDefault();
              void executeInspection(report.submittedUrl || url, odsCode, {
                confirmed: selfConfirmed,
                practiceName: selfPracticeName,
                odsCode,
              });
            },
          }}
        />
      </div>
    );
  }

  if (audit) {
    return (
      <div ref={resultRef} tabIndex="-1" role="region" aria-label="Inspection results" className="focus:outline-none">
        <InspectionReport
          key={audit.id}
          audit={audit}
          previous={previous}
          earlier={earlierAudits(audit.report)}
          saveProblem={saveProblem}
          onRate={rate}
          onReviewChange={changeReview}
          onChoosePrevious={(id) => setPrevious(loadSavedAudit(id))}
          onOpenPreviousFile={(contents) => setPrevious(parseAuditFile(contents))}
          onFreshCheck={() => checkAgain(audit.report.normalizedUrl, audit.report.validation?.practice?.odsCode)}
          onNewInspection={() => {
            void trackPracticeAccessEvent(PRACTICE_ACCESS_EVENT_TYPES.NEW_INSPECTION_STARTED, { report: audit.report });
            resetToForm({ clearUrl: true });
          }}
          onExport={handleReportExport}
        />
      </div>
    );
  }

  if (requestError) {
    return (
      <InspectionError
        error={requestError}
        onRetry={requestError.retry}
        onEditWebsite={() => resetToForm({ clearUrl: false })}
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {onExit && (
        <button
          type="button"
          onClick={handleExit}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
          <ArrowLeft size={15} aria-hidden="true" /> Back to tools
        </button>
      )}

      <Card className="overflow-hidden border-2 border-blue-200 bg-gradient-to-br from-blue-50 via-white to-indigo-50 p-5 sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#005EB8] text-white shadow-sm">
            <ScanSearch size={28} aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Practice Website Inspector</h1>
              <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-700">Public websites</span>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Check a GP practice website against all 50 usability standards in NHS England’s benchmarking tool, add your own review, and see what has changed since last time.
            </p>
          </div>
        </div>
      </Card>

      {notice && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900" role="status">
          {notice}
        </div>
      )}

      <Card className="p-5 sm:p-7">
        <InspectorForm
          url={url}
          onUrlChange={(value) => { setUrl(value); setUrlError(''); setNotice(''); }}
          onSubmit={(event) => { event.preventDefault(); void executeInspection(url, ''); }}
          urlError={urlError}
          inputRef={urlInputRef}
        />
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
          <ShieldCheck size={19} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-emerald-900">
            The inspector only checks publicly available website pages. It does not access clinical systems or patient information.
          </p>
        </div>
      </Card>

      <SavedAudits
        onOpen={(next) => showAudit(next)}
        onOpenFile={(contents) => showAudit(parseAuditFile(contents))}
        onCheckAgain={(entry) => checkAgain(entry.url, entry.odsCode)}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <CheckCircle2 size={18} aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800">What it checks</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                NHS England’s 50 usability standards and 34 compliance rows, newer GP contract requirements, broken links, and accessibility errors in the page code. A few checks need a person, and the report shows how to do them.
              </p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <LockKeyhole size={18} aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800">Safe boundaries</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                It never signs in, submits patient forms, creates appointments or sends requests to the practice. Results support improvement and are not an official compliance assessment.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
