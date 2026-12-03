import React, { lazy, Suspense, useState, useEffect, useCallback } from 'react';
import {
  X, Lock, Users, RefreshCw, Download, Shield, AlertTriangle,
  Sparkles, Trash2, Search, AlertCircle, CheckCircle, Megaphone,
  Plus, Edit3, Eye, EyeOff, Save, XCircle, Mail, Send, Calendar, LayoutDashboard, Star, Gamepad2,
  BarChart3, Settings, ArrowLeft, LogOut, Newspaper, PenLine, FlaskConical, FileCode2, CalendarClock
} from 'lucide-react';
import AdminDashboard from './AdminDashboard';
import GameAnalytics from './GameAnalytics';
import CaipMonthlyRuns, { AiModelPanel } from './CaipMonthlyRuns';
import CachedAnalysisMonths from './CachedAnalysisMonths';
const SystmOneTemplateCreator = lazy(() => import('./SystmOneTemplateCreator.jsx'));
import logo from '../../assets/logo.png';
import {
  listAllAnalyses,
  deleteAllAnalysesForPractice,
  clearAllAnalyses,
  listPracticeUsage,
  listTestimonials,
} from '../../utils/caipAnalysisStorage';
import {
  listNews,
  createNews,
  updateNews,
  deleteNews,
  toggleNewsActive,
  seedDefaultNews,
} from '../../utils/newsStorage';
import { MONTHS_NEWEST_FIRST } from '../../assets/appt/index.js';
import {
  adminFetch,
  signInAsAdmin,
  signOutAdmin,
  watchAdminSession,
} from '../../firebase/adminAuth.js';

/**
 * Tab groups for the full admin page. Analytics is read-only reporting;
 * Management is everything that changes what users see or receive.
 */
const TAB_GROUPS = [
  {
    id: 'analytics',
    label: 'Analytics',
    icon: BarChart3,
    description: 'Usage, AI analyses and engagement reporting',
    tabs: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'usage', label: 'Practice Usage', icon: Users },
      { id: 'analyses', label: 'CAIP AI Analyses', icon: Sparkles },
      { id: 'game', label: 'Mini-game', icon: Gamepad2 },
    ],
  },
  {
    id: 'management',
    label: 'Management',
    icon: Settings,
    description: 'Monthly CAIP runs, news, subscribers, broadcasts, testimonials and testing',
    tabs: [
      { id: 'caip-runs', label: 'Monthly CAIP Runs', icon: CalendarClock },
      { id: 'news', label: 'News', icon: Megaphone },
      { id: 'subscribers', label: 'Subscribers', icon: Mail },
      { id: 'testimonials', label: 'Testimonials', icon: Star },
      { id: 'testing', label: 'Testing', icon: FlaskConical },
    ],
  },
];

const TAB_TO_GROUP = TAB_GROUPS.reduce((acc, group) => {
  group.tabs.forEach(tab => { acc[tab.id] = group.id; });
  return acc;
}, {});

/** Badge counts shown on sub-tabs, keyed by tab id. */
const TAB_COUNTS = {
  analyses: Object.assign(c => c.analyses, { tone: 'bg-purple-100 text-purple-700' }),
  news: Object.assign(c => c.activeNews, { tone: 'bg-emerald-100 text-emerald-700' }),
  subscribers: Object.assign(c => c.verifiedSubs, { tone: 'bg-blue-100 text-blue-700' }),
  testimonials: Object.assign(c => c.testimonials, { tone: 'bg-amber-100 text-amber-700' }),
};

const AdminPage = () => {
  const [adminUser, setAdminUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [activeGroup, setActiveGroup] = useState('analytics');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [templateCreatorLoaded, setTemplateCreatorLoaded] = useState(false);
  const [showTemplateCreator, setShowTemplateCreator] = useState(false);
  const closeTemplateCreator = useCallback(() => setShowTemplateCreator(false), []);

  // Practice usage state
  const [practices, setPractices] = useState([]);
  const [practicesLoading, setPracticesLoading] = useState(false);
  const [practicesError, setPracticesError] = useState('');

  // CAIP analyses state
  const [analyses, setAnalyses] = useState([]);
  const [analysesLoading, setAnalysesLoading] = useState(false);
  const [analysesError, setAnalysesError] = useState('');
  const [deleteSearch, setDeleteSearch] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteResult, setDeleteResult] = useState(null); // { type: 'success'|'error', message }
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Testimonials state
  const [testimonials, setTestimonials] = useState([]);
  const [testimonialsLoading, setTestimonialsLoading] = useState(false);
  const [testimonialsError, setTestimonialsError] = useState('');

  // News state
  const [newsItems, setNewsItems] = useState([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState('');
  const [editingNews, setEditingNews] = useState(null); // null | 'new' | newsId
  // `notifySubscribers` is intentionally never persisted with the news item —
  // it is a one-off action for this save only, and always starts unticked so a
  // routine edit can never fire an unintended email blast.
  const [newsForm, setNewsForm] = useState({ headline: '', body: '', active: true, priority: 0, notifySubscribers: false });
  const [newsSaving, setNewsSaving] = useState(false);
  const [newsResult, setNewsResult] = useState(null);
  const [confirmDeleteNewsId, setConfirmDeleteNewsId] = useState(null);

  const [loginLoading, setLoginLoading] = useState(false);

  // Subscribers tab state
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState('');
  const [subStats, setSubStats] = useState(null);
  const [subscribers, setSubscribers] = useState([]);
  const [dispatches, setDispatches] = useState([]);

  // Monthly update send state
  const [updateMonth, setUpdateMonth] = useState(MONTHS_NEWEST_FIRST?.[0] || '');
  const [sendDryRun, setSendDryRun] = useState(null); // { targeted, genericVariants }
  const [sendResult, setSendResult] = useState(null); // { type, message }
  const [sending, setSending] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);

  // Preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewSubject, setPreviewSubject] = useState('');
  const [previewMeta, setPreviewMeta] = useState(null); // { newsItemsIncluded }
  const [previewError, setPreviewError] = useState('');

  // Broadcast state — the custom "CAIP.app Update" and news-only emails.
  // `mode` picks which composer is showing; both share the send/preview flow.
  const [broadcastMode, setBroadcastMode] = useState('custom-update');
  const [broadcastForm, setBroadcastForm] = useState({
    subject: '', heading: '', bodyText: '', ctaLabel: '', ctaUrl: '', intro: '',
  });
  const [broadcastNewsIds, setBroadcastNewsIds] = useState([]);
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [broadcastBusy, setBroadcastBusy] = useState('');
  const [broadcastResult, setBroadcastResult] = useState(null);
  const [broadcastDryRun, setBroadcastDryRun] = useState(null);
  const [confirmBroadcast, setConfirmBroadcast] = useState(false);

  // Test send state
  const [sendingTest, setSendingTest] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState(null);
  const [lastTestRecipient, setLastTestRecipient] = useState('');
  const [sendingTestType, setSendingTestType] = useState('');

  const authed = Boolean(adminUser);

  // Resolve the Firebase session and verify the latest server-managed admin
  // custom claim before rendering or loading protected data.
  useEffect(() => {
    const unsubscribe = watchAdminSession(({ user, error }) => {
      setAdminUser(user);
      setAuthError(error?.message || '');
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Keep the tab and its group in step, whichever one the user changed.
  const selectTab = useCallback((tabId) => {
    setActiveTab(tabId);
    setActiveGroup(TAB_TO_GROUP[tabId] || 'analytics');
  }, []);

  const selectGroup = useCallback((groupId) => {
    setActiveGroup(groupId);
    const group = TAB_GROUPS.find(g => g.id === groupId);
    if (group && !group.tabs.some(t => t.id === activeTab)) {
      setActiveTab(group.tabs[0].id);
    }
  }, [activeTab]);

  const handleLogout = async () => {
    setAuthError('');
    await signOutAdmin();
  };

  const handleLogin = async () => {
    setLoginLoading(true);
    setAuthError('');
    try {
      const user = await signInAsAdmin();
      setAdminUser(user);
    } catch (error) {
      if (error?.code === 'auth/popup-closed-by-user') return;
      setAuthError(error?.message || 'Unable to sign in with Google.');
    } finally {
      setLoginLoading(false);
    }
  };

  const fetchPracticeUsage = useCallback(async () => {
    setPracticesLoading(true);
    setPracticesError('');
    try {
      const data = await listPracticeUsage();
      setPractices(data);
    } catch (error) {
      const msg = String(error?.message || '');
      if (error?.code === 'permission-denied' || /missing or insufficient permissions/i.test(msg)) {
        setPracticesError('Blocked by Firestore rules. Allow read access for practiceUsage.');
      } else {
        setPracticesError('Failed to load practice usage.');
      }
    } finally {
      setPracticesLoading(false);
    }
  }, []);

  const fetchAnalyses = useCallback(async () => {
    setAnalysesLoading(true);
    setAnalysesError('');
    try {
      const data = await listAllAnalyses();
      setAnalyses(data);
    } catch {
      setAnalysesError('Failed to load CAIP analyses.');
    } finally {
      setAnalysesLoading(false);
    }
  }, []);

  const fetchTestimonials = useCallback(async () => {
    setTestimonialsLoading(true);
    setTestimonialsError('');
    try {
      const data = await listTestimonials();
      setTestimonials(data);
    } catch {
      setTestimonialsError('Failed to load testimonials.');
    } finally {
      setTestimonialsLoading(false);
    }
  }, []);

  const fetchNews = useCallback(async () => {
    setNewsLoading(true);
    setNewsError('');
    try {
      const data = await listNews();
      setNewsItems(data);
    } catch {
      setNewsError('Failed to load news items.');
    } finally {
      setNewsLoading(false);
    }
  }, []);

  /**
   * Email one freshly saved news item to every verified subscriber. Kept
   * separate from the save itself so an email-delivery failure never makes it
   * look like the news item failed to save.
   */
  const notifyNewsItem = async (newsId, headline) => {
    try {
      const res = await adminFetch('/api/send-broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'news-digest', newsIds: [newsId], heading: headline }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return ` (email failed: ${data.error || 'unknown error'})`;
      return ` Emailed to ${data.sent}/${data.targeted} subscribers${data.failed > 0 ? ` — ${data.failed} failed` : ''}.`;
    } catch {
      return ' (email failed: could not reach the broadcast API)';
    }
  };

  const handleSaveNews = async () => {
    if (!newsForm.headline.trim() || !newsForm.body.trim()) return;
    setNewsSaving(true);
    setNewsResult(null);
    // Read the flag before the form is reset, and never persist it on the item.
    const shouldNotify = newsForm.notifySubscribers === true;
    const { notifySubscribers: _ignored, ...newsPayload } = newsForm;
    try {
      let savedId = editingNews;
      let message;
      if (editingNews === 'new') {
        const created = await createNews(newsPayload);
        savedId = created.id;
        message = 'News item created.';
      } else {
        await updateNews(editingNews, newsPayload);
        message = 'News item updated.';
      }

      if (shouldNotify && savedId) {
        setNewsResult({ type: 'success', message: `${message} Sending emails…` });
        message += await notifyNewsItem(savedId, newsPayload.headline);
      }

      setNewsResult({ type: 'success', message });
      setEditingNews(null);
      setNewsForm({ headline: '', body: '', active: true, priority: 0, notifySubscribers: false });
      fetchNews();
    } catch (err) {
      setNewsResult({ type: 'error', message: err.message || 'Failed to save news.' });
    } finally {
      setNewsSaving(false);
    }
  };

  const handleDeleteNews = async (id) => {
    if (confirmDeleteNewsId !== id) { setConfirmDeleteNewsId(id); return; }
    try {
      await deleteNews(id);
      setConfirmDeleteNewsId(null);
      setNewsResult({ type: 'success', message: 'News item deleted.' });
      fetchNews();
    } catch {
      setNewsResult({ type: 'error', message: 'Failed to delete news item.' });
    }
  };

  const handleToggleActive = async (id) => {
    try {
      await toggleNewsActive(id);
      fetchNews();
    } catch {
      setNewsResult({ type: 'error', message: 'Failed to toggle news status.' });
    }
  };

  const startEditNews = (item) => {
    setEditingNews(item.id);
    setNewsForm({ headline: item.headline, body: item.body, active: item.active, priority: item.priority || 0, notifySubscribers: false });
    setNewsResult(null);
    setConfirmDeleteNewsId(null);
  };

  const startNewNews = () => {
    setEditingNews('new');
    setNewsForm({ headline: '', body: '', active: true, priority: 0, notifySubscribers: false });
    setNewsResult(null);
    setConfirmDeleteNewsId(null);
  };

  const cancelEditNews = () => {
    setEditingNews(null);
    setNewsForm({ headline: '', body: '', active: true, priority: 0, notifySubscribers: false });
  };

  const fetchSubscriptions = useCallback(async () => {
    setSubsLoading(true);
    setSubsError('');
    try {
      const res = await adminFetch('/api/subscriptions-list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) { setSubsError(data.error || 'Failed to load subscriptions.'); return; }
      setSubStats(data.stats);
      setSubscribers(data.subscribers || []);
      setDispatches(data.dispatches || []);
    } catch {
      setSubsError('Unable to reach subscriptions API.');
    } finally {
      setSubsLoading(false);
    }
  }, []);

  const handlePreviewAudience = async () => {
    setSendResult(null);
    setSendDryRun(null);
    try {
      const res = await adminFetch('/api/send-monthly-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: updateMonth, dryRun: true }),
      });
      const data = await res.json();
      if (!res.ok) { setSendResult({ type: 'error', message: data.error || 'Preview failed.' }); return; }
      setSendDryRun({ targeted: data.targeted, genericVariants: data.genericVariants || 0, skippedForAnalysis: data.skippedForAnalysis || 0 });
    } catch {
      setSendResult({ type: 'error', message: 'Unable to reach send API.' });
    }
  };

  const handleSendMonthlyUpdate = async () => {
    if (!updateMonth) { setSendResult({ type: 'error', message: 'Choose a month first.' }); return; }
    if (!confirmSend) { setConfirmSend(true); return; }
    setSending(true);
    setSendResult(null);
    try {
      const res = await adminFetch('/api/send-monthly-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: updateMonth }),
      });
      const data = await res.json();
      if (!res.ok) { setSendResult({ type: 'error', message: data.error || 'Send failed.' }); return; }
      const genericNote = data.genericVariants > 0 ? ` (${data.genericVariants} generic — no practice on file)` : '';
      const skippedNote = data.skippedForAnalysis > 0 ? ` · ${data.skippedForAnalysis} skipped (they get the monthly CAIP Analysis)` : '';
      const newsNote = typeof data.newsItemsIncluded === 'number' ? ` · ${data.newsItemsIncluded} news item${data.newsItemsIncluded === 1 ? '' : 's'} included` : '';
      setSendResult({
        type: 'success',
        message: `Sent to ${data.sent}/${data.targeted}${data.failed > 0 ? ` — ${data.failed} failed` : ''}${genericNote}${skippedNote}${newsNote}.`,
      });
      setConfirmSend(false);
      setSendDryRun(null);
      fetchSubscriptions();
    } catch {
      setSendResult({ type: 'error', message: 'Unable to reach send API.' });
    } finally {
      setSending(false);
    }
  };

  const handleLoadPreview = async () => {
    if (!updateMonth) { setPreviewError('Choose a month first.'); return; }
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewHtml('');
    setPreviewSubject('');
    setPreviewMeta(null);
    try {
      const res = await adminFetch('/api/preview-monthly-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: updateMonth }),
      });
      const data = await res.json();
      if (!res.ok) { setPreviewError(data.error || 'Preview failed.'); return; }
      setPreviewHtml(data.html || '');
      setPreviewSubject(data.subject || '');
      setPreviewMeta({ newsItemsIncluded: data.newsItemsIncluded || 0 });
    } catch {
      setPreviewError('Unable to reach preview API.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewHtml('');
    setPreviewSubject('');
    setPreviewMeta(null);
    setPreviewError('');
  };

  /* ----------------------------- Broadcasts ----------------------------- */

  /** Payload shared by every broadcast call, so preview/test/send stay identical. */
  const buildBroadcastPayload = useCallback(() => (
    broadcastMode === 'custom-update'
      ? {
          type: 'custom-update',
          subject: broadcastForm.subject,
          heading: broadcastForm.heading,
          bodyText: broadcastForm.bodyText,
          ctaLabel: broadcastForm.ctaLabel,
          ctaUrl: broadcastForm.ctaUrl,
        }
      : {
          type: 'news-digest',
          subject: broadcastForm.subject,
          heading: broadcastForm.heading,
          intro: broadcastForm.intro,
          newsIds: broadcastNewsIds,
        }
  ), [broadcastMode, broadcastForm, broadcastNewsIds]);

  const broadcastReady = broadcastMode === 'custom-update'
    ? Boolean(broadcastForm.heading.trim() && broadcastForm.bodyText.trim())
    : broadcastNewsIds.length > 0;

  const callBroadcast = useCallback(async (extra, { busyLabel } = {}) => {
    setBroadcastBusy(busyLabel || 'working');
    setBroadcastResult(null);
    try {
      const res = await adminFetch('/api/send-broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildBroadcastPayload(), ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBroadcastResult({ type: 'error', message: data.error || 'Broadcast request failed.' });
        return null;
      }
      return data;
    } catch {
      setBroadcastResult({ type: 'error', message: 'Unable to reach the broadcast API.' });
      return null;
    } finally {
      setBroadcastBusy('');
    }
  }, [buildBroadcastPayload]);

  const handleBroadcastPreview = async () => {
    const data = await callBroadcast({ preview: true }, { busyLabel: 'preview' });
    if (!data) return;
    setPreviewHtml(data.html || '');
    setPreviewSubject(data.subject || '');
    setPreviewMeta(null);
    setPreviewError('');
  };

  const handleBroadcastAudience = async () => {
    const data = await callBroadcast({ dryRun: true }, { busyLabel: 'audience' });
    if (data) setBroadcastDryRun({ targeted: data.targeted });
  };

  const handleBroadcastTest = async () => {
    const requested = window.prompt('Send a test of this email to:', lastTestRecipient || '');
    if (requested === null) return;
    const email = requested.trim();
    if (!email) {
      setBroadcastResult({ type: 'error', message: 'Email address is required.' });
      return;
    }
    const data = await callBroadcast({ testEmail: email }, { busyLabel: 'test' });
    if (!data) return;
    setLastTestRecipient(data.email || email);
    setBroadcastResult({ type: 'success', message: `Test email sent to ${data.email || email}.` });
  };

  const handleBroadcastSend = async () => {
    if (!broadcastReady) return;
    if (!confirmBroadcast) { setConfirmBroadcast(true); return; }
    setBroadcastSending(true);
    const data = await callBroadcast({}, { busyLabel: 'send' });
    setBroadcastSending(false);
    if (!data) return;
    setConfirmBroadcast(false);
    setBroadcastDryRun(null);
    setBroadcastResult({
      type: data.failed > 0 ? 'error' : 'success',
      message: `Sent to ${data.sent}/${data.targeted}${data.failed > 0 ? ` — ${data.failed} failed` : ''}.`,
    });
    fetchSubscriptions();
  };

  const toggleBroadcastNewsId = (id) => {
    setConfirmBroadcast(false);
    setBroadcastNewsIds(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]));
  };

  const handleSendTestUpdate = async () => {
    if (!updateMonth) { setTestEmailResult({ type: 'error', message: 'Choose a month first.' }); return; }
    const requested = window.prompt(`Send a test ${updateMonth} update email to:`, lastTestRecipient || '');
    if (requested === null) return;
    const email = requested.trim();
    if (!email) { setTestEmailResult({ type: 'error', message: 'Email address is required.' }); return; }
    setSendingTest(true);
    setTestEmailResult(null);
    try {
      const res = await adminFetch('/api/send-test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'monthly-update', email, month: updateMonth }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setTestEmailResult({ type: 'error', message: data.error || 'Failed to send test email.' }); return; }
      setLastTestRecipient(data.email || email);
      setTestEmailResult({ type: 'success', message: `Test ${updateMonth} update sent to ${data.email || email}.` });
    } catch {
      setTestEmailResult({ type: 'error', message: 'Unable to reach test email API.' });
    } finally {
      setSendingTest(false);
    }
  };

  const handleExportSubscribers = () => {
    const verified = subscribers.filter(s => s.verified);
    const lines = verified.map(s => [
      s.email,
      s.odsCode || '',
      s.practiceName || '',
      s.signupSource || '',
      formatTimestamp(s.verifiedAt),
    ].join('\t'));
    const content = ['Email\tODS\tPractice\tSource\tVerified', ...lines].join('\n');
    downloadFile(content, 'caip-subscribers.txt', 'text/plain');
  };

  const handleSendTestEmail = async (type) => {
    const promptLabel = {
      verification: 'Send test verification email to:',
      'monthly-update': `Send test ${updateMonth || 'monthly update'} email to:`,
    };

    const requestedEmail = window.prompt(promptLabel[type] || 'Send test email to:', lastTestRecipient || '');
    if (requestedEmail === null) return;

    const email = requestedEmail.trim();
    if (!email) {
      setTestEmailResult({ type: 'error', message: 'Email address is required.' });
      return;
    }

    setSendingTestType(type);
    setTestEmailResult(null);

    try {
      const body = type === 'monthly-update'
        ? { type, email, month: updateMonth }
        : { type, email };
      const res = await adminFetch('/api/send-test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestEmailResult({ type: 'error', message: data.error || 'Failed to send test email.' });
        return;
      }

      setLastTestRecipient(data.email || email);
      setTestEmailResult({
        type: 'success',
        message: `${data.label || 'Test email'} sent to ${data.email || email}.`,
      });
    } catch {
      setTestEmailResult({ type: 'error', message: 'Unable to reach test email API.' });
    } finally {
      setSendingTestType('');
    }
  };

  useEffect(() => {
    if (authed) {
      fetchPracticeUsage();
      fetchAnalyses();
      fetchNews();
      fetchSubscriptions();
      fetchTestimonials();
    }
  }, [authed, fetchPracticeUsage, fetchAnalyses, fetchNews, fetchSubscriptions, fetchTestimonials]);

  const handleExportPractices = () => {
    const lines = practices.map(p => [
      p.gpName || 'Unknown',
      p.odsCode || p.id || '',
      p.pcnName || '',
      p.icbName || p.subICBName || '',
      formatTimestamp(p.lastUsed)
    ].join('\t'));
    const content = ['Practice Name\tODS Code\tPCN\tICB\tLast Used', ...lines].join('\n');
    downloadFile(content, 'caip-practice-usage.txt', 'text/plain');
  };

  const handleDeletePracticeAnalyses = async () => {
    const term = deleteSearch.trim();
    if (!term) return;
    setDeleting(true);
    setDeleteResult(null);
    try {
      // Find matching ODS codes in analyses list
      const matched = analyses.filter(a =>
        a.odsCode?.toLowerCase() === term.toLowerCase() ||
        a.practiceName?.toLowerCase().includes(term.toLowerCase())
      );
      if (matched.length === 0) {
        setDeleteResult({ type: 'error', message: `No analyses found for "${term}"` });
        return;
      }
      const odsCode = matched[0].odsCode;
      const count = await deleteAllAnalysesForPractice(odsCode);
      setDeleteResult({ type: 'success', message: `Deleted ${count} analysis record(s) for ${matched[0].practiceName || odsCode}` });
      setDeleteSearch('');
      fetchAnalyses();
    } catch {
      setDeleteResult({ type: 'error', message: 'Failed to delete analyses. Check Firestore permissions.' });
    } finally {
      setDeleting(false);
    }
  };

  const handleClearAll = async () => {
    if (!confirmClearAll) { setConfirmClearAll(true); return; }
    setClearingAll(true);
    setDeleteResult(null);
    try {
      const count = await clearAllAnalyses();
      setDeleteResult({ type: 'success', message: `Cleared all ${count} stored AI analyses.` });
      setConfirmClearAll(false);
      fetchAnalyses();
    } catch {
      setDeleteResult({ type: 'error', message: 'Failed to clear analyses. Check Firestore permissions.' });
    } finally {
      setClearingAll(false);
    }
  };

  const downloadFile = (content, filename, type) => {
    const blob = new Blob([content], { type: `${type};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const formatTimestamp = (timestamp) => {
    if (!timestamp) return '-';
    const date = timestamp?.toDate?.() || new Date(timestamp);
    if (isNaN(date.getTime())) return '-';
    return date.toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  };

  // Unique practices in analyses (for the search suggestions)
  const analysisPractices = [...new Map(analyses.map(a => [a.odsCode, a])).values()];
  const filteredSuggestions = deleteSearch.length > 1
    ? analysisPractices.filter(a =>
        a.odsCode?.toLowerCase().includes(deleteSearch.toLowerCase()) ||
        a.practiceName?.toLowerCase().includes(deleteSearch.toLowerCase())
      ).slice(0, 5)
    : [];
  const testEmailActions = [
    {
      id: 'verification',
      label: 'Verification email',
      description: 'Sends the confirmation email a user receives after subscribing.',
    },
    {
      id: 'monthly-update',
      label: 'Monthly update email',
      description: 'Sends a sample of the combined data + news email subscribers receive each month.',
    },
  ];

  const currentGroup = TAB_GROUPS.find(g => g.id === activeGroup) || TAB_GROUPS[0];
  const counts = {
    analyses: analyses.length,
    activeNews: newsItems.filter(n => n.active).length,
    verifiedSubs: subStats?.verified || 0,
    testimonials: testimonials.length,
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Page header */}
      <header className="bg-gradient-to-r from-slate-800 to-slate-900 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="bg-white rounded-lg p-1.5 shrink-0">
                <img src={logo} alt="CAIP.app" className="h-7 w-7 object-contain" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold flex items-center gap-2">
                  <Shield size={18} className="shrink-0" />
                  Admin
                </h1>
                <p className="text-xs text-white/70 truncate">
                  {authed ? currentGroup.description : 'Restricted area — approved account required'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {authed && (
                <div className="flex items-center gap-2">
                  <span className="hidden md:inline text-xs text-white/70 max-w-52 truncate">
                    {adminUser.email}
                  </span>
                  <button
                    onClick={handleLogout}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                  >
                    <LogOut size={13} /> <span className="hidden sm:inline">Sign out</span>
                  </button>
                </div>
              )}
              <a
                href="/"
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
              >
                <ArrowLeft size={13} /> <span className="hidden sm:inline">Back to app</span>
              </a>
            </div>
          </div>
        </div>

        {/* Top-level group navigation */}
        {authed && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex gap-1">
              {TAB_GROUPS.map(group => {
                const GroupIcon = group.icon;
                const isActive = group.id === activeGroup;
                return (
                  <button
                    key={group.id}
                    onClick={() => selectGroup(group.id)}
                    className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-t-lg transition-colors ${
                      isActive ? 'bg-slate-50 text-slate-900' : 'text-white/70 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <GroupIcon size={15} />
                    {group.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {!authReady ? (
          <div className="max-w-xs mx-auto py-20 text-center">
            <RefreshCw className="mx-auto text-slate-400 mb-3 animate-spin" size={28} />
            <p className="text-sm text-slate-600">Checking administrator session…</p>
          </div>
        ) : !authed ? (
          <div className="max-w-xs mx-auto py-16">
            <div className="text-center mb-6">
              <Lock className="mx-auto text-slate-400 mb-2" size={32} />
              <p className="text-sm text-slate-700 font-medium">Sign in to CAIP Admin</p>
              <p className="text-xs text-slate-500 mt-1">Only approved Google accounts can continue.</p>
            </div>
            <div className="space-y-3">
              {authError && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}
              <button
                type="button"
                onClick={handleLogin}
                disabled={loginLoading}
                className="w-full py-2.5 bg-slate-800 text-white text-sm font-medium rounded-lg hover:bg-slate-900 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loginLoading ? <RefreshCw size={15} className="animate-spin" /> : <Shield size={15} />}
                {loginLoading ? 'Signing in…' : 'Continue with Google'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Sub-tab navigation for the active group */}
            <div className="flex flex-wrap gap-1 mb-6 border-b border-slate-200">
              {currentGroup.tabs.map(tab => {
                const TabIcon = tab.icon;
                const count = TAB_COUNTS[tab.id]?.(counts);
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => selectTab(tab.id)}
                    className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px ${
                      isActive ? 'border-slate-800 text-slate-800' : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <TabIcon size={14} className="inline mr-1.5 -mt-0.5" />
                    {tab.label}
                    {count > 0 && (
                      <span className={`ml-1.5 text-xs font-semibold px-1.5 py-0.5 rounded-full ${TAB_COUNTS[tab.id].tone}`}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Dashboard Tab */}
            {activeTab === 'dashboard' && <AdminDashboard />}

            {/* Mini-game Analytics Tab */}
            {activeTab === 'game' && <GameAnalytics />}

            {/* Monthly scheduled CAIP Analyses: confirm a data refresh, follow the run */}
            {activeTab === 'caip-runs' && <CaipMonthlyRuns />}

            {/* Practice Usage Tab */}
            {activeTab === 'usage' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-600">{practices.length} practices recorded</p>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={fetchPracticeUsage}
                      className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800"
                    >
                      <RefreshCw size={12} />
                      Refresh
                    </button>
                    <button
                      onClick={handleExportPractices}
                      disabled={practices.length === 0}
                      className={`flex items-center gap-1 text-xs ${practices.length === 0 ? 'text-slate-300' : 'text-blue-600 hover:text-blue-700'}`}
                    >
                      <Download size={12} />
                      Export .txt
                    </button>
                  </div>
                </div>

                {practicesLoading ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Loading practices...</p>
                ) : practicesError ? (
                  <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    <p className="text-sm text-amber-700">{practicesError}</p>
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-slate-600">
                        <tr>
                          <th className="text-left px-3 py-2">Practice</th>
                          <th className="text-left px-3 py-2">ODS</th>
                          <th className="text-left px-3 py-2">PCN</th>
                          <th className="text-left px-3 py-2">ICB</th>
                          <th className="text-left px-3 py-2">Last Used</th>
                        </tr>
                      </thead>
                      <tbody>
                        {practices.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-slate-500 text-center">No practice usage recorded yet.</td>
                          </tr>
                        )}
                        {practices.map((p) => (
                          <tr key={p.id} className="border-t border-slate-100">
                            <td className="px-3 py-2 text-slate-800">{p.gpName || 'Unknown'}</td>
                            <td className="px-3 py-2 text-slate-600">{p.odsCode || p.id}</td>
                            <td className="px-3 py-2 text-slate-600">{p.pcnName || '-'}</td>
                            <td className="px-3 py-2 text-slate-600">{p.icbName || p.subICBName || '-'}</td>
                            <td className="px-3 py-2 text-slate-500">{formatTimestamp(p.lastUsed)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* CAIP AI Analyses Tab */}
            {activeTab === 'analyses' && (
              <div className="space-y-5">

                {/* The model and settings in force, from the server's environment variables */}
                <AiModelPanel />

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-purple-800">{analyses.length}</p>
                    <p className="text-xs text-purple-600">Cached Analyses</p>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-slate-800">{analysisPractices.length}</p>
                    <p className="text-xs text-slate-500">Unique Practices</p>
                  </div>
                  <div className="flex items-center justify-center">
                    <button
                      onClick={fetchAnalyses}
                      className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800"
                    >
                      <RefreshCw size={12} />
                      Refresh
                    </button>
                  </div>
                </div>

                {/* Archive or delete one month of analyses */}
                <CachedAnalysisMonths refreshToken={analyses} onChanged={fetchAnalyses} />

                {/* Delete practice analyses */}
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3">
                  <p className="text-sm font-semibold text-amber-900">Delete practice analysis</p>
                  <p className="text-xs text-amber-700">Search by practice name or ODS code. Deleting allows that practice to regenerate a fresh AI analysis.</p>
                  <div className="relative">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={deleteSearch}
                          onChange={(e) => { setDeleteSearch(e.target.value); setDeleteResult(null); setConfirmClearAll(false); }}
                          placeholder="Practice name or ODS code..."
                          className="w-full pl-8 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        {filteredSuggestions.length > 0 && (
                          <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-10 max-h-40 overflow-y-auto">
                            {filteredSuggestions.map(a => (
                              <button
                                key={a.odsCode}
                                onClick={() => setDeleteSearch(a.odsCode)}
                                className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 border-b border-slate-100 last:border-0"
                              >
                                <span className="font-medium text-slate-800">{a.practiceName}</span>
                                <span className="text-slate-400 ml-2">{a.odsCode}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={handleDeletePracticeAnalyses}
                        disabled={!deleteSearch.trim() || deleting}
                        className="flex items-center gap-1.5 px-3 py-2 bg-amber-600 text-white text-sm font-medium rounded-lg hover:bg-amber-700 transition-colors disabled:opacity-40"
                      >
                        <Trash2 size={14} />
                        {deleting ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </div>

                  {deleteResult && (
                    <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                      deleteResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {deleteResult.type === 'success'
                        ? <CheckCircle size={13} />
                        : <AlertCircle size={13} />
                      }
                      {deleteResult.message}
                    </div>
                  )}
                </div>

                {/* Clear all analyses */}
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 space-y-3">
                  <p className="text-sm font-semibold text-red-900">Clear all AI analyses</p>
                  <p className="text-xs text-red-700">Clears all {analyses.length} cached analyses, every month, so every practice regenerates a fresh one. Nothing is archived. To keep the other months, archive or delete one month under Analyses by month instead.</p>
                  <p className="text-xs text-indigo-700">
                    For the monthly data refresh, use{' '}
                    <button type="button" onClick={() => selectTab('caip-runs')} className="font-semibold underline">Monthly CAIP Runs</button>
                    {' '}instead: it archives earlier months’ analyses, then generates and emails every scheduled practice’s analysis.
                  </p>
                  <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle size={13} className="shrink-0" />
                    The lifetime AI-analysis running total and the Dashboard history are kept — they are not affected by this reset.
                  </p>
                  <button
                    onClick={handleClearAll}
                    disabled={clearingAll || analyses.length === 0}
                    className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-40 ${
                      confirmClearAll
                        ? 'bg-red-600 text-white hover:bg-red-700'
                        : 'bg-white border border-red-300 text-red-700 hover:bg-red-100'
                    }`}
                  >
                    <Trash2 size={14} />
                    {clearingAll ? 'Clearing...' : confirmClearAll ? 'Confirm — Delete All' : 'Clear All Analyses'}
                  </button>
                  {confirmClearAll && !clearingAll && (
                    <p className="text-xs text-red-600 font-medium">Click again to confirm. This cannot be undone.</p>
                  )}
                </div>

                {/* Analyses table */}
                {analysesLoading ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Loading analyses...</p>
                ) : analysesError ? (
                  <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    <p className="text-sm text-amber-700">{analysesError}</p>
                  </div>
                ) : (
                  <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-slate-600">
                        <tr>
                          <th className="text-left px-3 py-2">Practice</th>
                          <th className="text-left px-3 py-2">ODS</th>
                          <th className="text-left px-3 py-2">Month</th>
                          <th className="text-left px-3 py-2">Generated</th>
                          <th className="text-left px-3 py-2">Prompt v</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analyses.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-slate-500 text-center">No CAIP analyses stored yet.</td>
                          </tr>
                        )}
                        {analyses.map((a) => (
                          <tr key={a.id} className="border-t border-slate-100 hover:bg-slate-50">
                            <td className="px-3 py-2 text-slate-800">{a.practiceName || 'Unknown'}</td>
                            <td className="px-3 py-2 text-slate-600 font-mono">{a.odsCode}</td>
                            <td className="px-3 py-2 text-slate-600">{a.month}</td>
                            <td className="px-3 py-2 text-slate-500">{formatTimestamp(a.generatedAt)}</td>
                            <td className="px-3 py-2 text-slate-400">{a.promptVersion || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* News Management Tab */}
            {activeTab === 'news' && (
              <div className="space-y-5">

                {/* Header with add button */}
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-600">
                    {newsItems.length} news item{newsItems.length !== 1 ? 's' : ''} ({newsItems.filter(n => n.active).length} active)
                  </p>
                  <div className="flex items-center gap-3">
                    <button onClick={fetchNews} className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800">
                      <RefreshCw size={12} /> Refresh
                    </button>
                    <button
                      onClick={startNewNews}
                      disabled={editingNews !== null}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-40"
                    >
                      <Plus size={14} /> Add News
                    </button>
                  </div>
                </div>

                {/* Result message */}
                {newsResult && (
                  <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                    newsResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}>
                    {newsResult.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                    {newsResult.message}
                  </div>
                )}

                {/* Add/Edit form */}
                {editingNews !== null && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
                    <p className="text-sm font-semibold text-blue-900">
                      {editingNews === 'new' ? 'New News Item' : 'Edit News Item'}
                    </p>
                    <input
                      type="text"
                      value={newsForm.headline}
                      onChange={(e) => setNewsForm(f => ({ ...f, headline: e.target.value }))}
                      placeholder="Headline"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                      maxLength={120}
                    />
                    <textarea
                      value={newsForm.body}
                      onChange={(e) => setNewsForm(f => ({ ...f, body: e.target.value }))}
                      placeholder="Body text..."
                      rows={3}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400 resize-none"
                      maxLength={500}
                    />
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={newsForm.active}
                          onChange={(e) => setNewsForm(f => ({ ...f, active: e.target.checked }))}
                          className="rounded border-slate-300"
                        />
                        Active (visible to users)
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        Priority:
                        <input
                          type="number"
                          value={newsForm.priority}
                          onChange={(e) => setNewsForm(f => ({ ...f, priority: parseInt(e.target.value) || 0 }))}
                          className="w-16 px-2 py-1 text-xs border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400"
                          min={0}
                          max={99}
                        />
                        <span className="text-slate-400">(higher = shown first)</span>
                      </label>
                    </div>

                    {/* One-off email on save. Always starts unticked. */}
                    <label className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                      newsForm.notifySubscribers
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}>
                      <input
                        type="checkbox"
                        checked={newsForm.notifySubscribers}
                        onChange={(e) => setNewsForm(f => ({ ...f, notifySubscribers: e.target.checked }))}
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <span className="text-xs">
                        <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                          <Mail size={13} />
                          Email this to all subscribers on save
                        </span>
                        <span className="block text-slate-600 mt-0.5 leading-relaxed">
                          Sends a one-off news email to every verified subscriber
                          {subStats?.verified > 0 ? ` (${subStats.verified} right now)` : ''}, staggered to
                          respect rate limits. Leave unticked to just publish quietly to the site.
                        </span>
                      </span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleSaveNews}
                        disabled={newsSaving || !newsForm.headline.trim() || !newsForm.body.trim()}
                        className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-40"
                      >
                        <Save size={14} />
                        {newsSaving
                          ? (newsForm.notifySubscribers ? 'Saving & sending…' : 'Saving...')
                          : (newsForm.notifySubscribers ? 'Save & email subscribers' : 'Save')}
                      </button>
                      <button
                        onClick={cancelEditNews}
                        className="flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors"
                      >
                        <XCircle size={14} /> Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* News items list */}
                {newsLoading ? (
                  <p className="text-sm text-slate-500 py-4 text-center">Loading news...</p>
                ) : newsError ? (
                  <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    <p className="text-sm text-amber-700">{newsError}</p>
                  </div>
                ) : newsItems.length === 0 ? (
                  <div className="text-center py-4 space-y-3">
                    <p className="text-sm text-slate-500">No news items yet. Click "Add News" to create one.</p>
                    <button
                      onClick={async () => { await seedDefaultNews(); fetchNews(); setNewsResult({ type: 'success', message: 'Seeded default news item.' }); }}
                      className="text-xs text-blue-600 hover:text-blue-700 underline"
                    >
                      Seed default news item
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {newsItems.map(item => (
                      <div
                        key={item.id}
                        className={`border rounded-lg p-4 transition-colors ${
                          item.active ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`inline-block w-2 h-2 rounded-full ${item.active ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                              <h4 className="text-sm font-bold text-slate-800 truncate">{item.headline}</h4>
                              {item.priority > 0 && (
                                <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-medium">P{item.priority}</span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 line-clamp-2">{item.body}</p>
                            <p className="text-[10px] text-slate-400 mt-1">
                              Created: {formatTimestamp(item.createdAt)}
                              {item.updatedAt && item.updatedAt.seconds !== item.createdAt?.seconds && (
                                <> · Updated: {formatTimestamp(item.updatedAt)}</>
                              )}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleToggleActive(item.id)}
                              className={`p-1.5 rounded-lg transition-colors ${item.active ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-400 hover:bg-slate-100'}`}
                              title={item.active ? 'Deactivate' : 'Activate'}
                            >
                              {item.active ? <Eye size={14} /> : <EyeOff size={14} />}
                            </button>
                            <button
                              onClick={() => startEditNews(item)}
                              disabled={editingNews !== null}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-30"
                              title="Edit"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              onClick={() => handleDeleteNews(item.id)}
                              className={`p-1.5 rounded-lg transition-colors ${
                                confirmDeleteNewsId === item.id
                                  ? 'bg-red-600 text-white'
                                  : 'text-red-500 hover:bg-red-50'
                              }`}
                              title={confirmDeleteNewsId === item.id ? 'Click again to confirm' : 'Delete'}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Testing Tab */}
            {activeTab === 'testing' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="rounded-xl bg-white p-3 text-[#005eb8] shadow-sm"><FileCode2 size={24} /></div>
                      <div>
                        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-blue-600">Experimental local tool</div>
                        <h3 className="text-sm font-bold text-slate-900">TPP SystmOne Auto Template Creator</h3>
                        <p className="mt-1 max-w-xl text-xs leading-5 text-slate-600">Describe a template, review its layout and download a SystmOne XML starting point.</p>
                      </div>
                    </div>
                    <button onClick={() => { setTemplateCreatorLoaded(true); setShowTemplateCreator(true); }} className="flex items-center gap-2 rounded-lg bg-[#005eb8] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-800"><Sparkles size={15} /> Open template creator</button>
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                  <p className="text-sm font-semibold text-slate-900">Email testing</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Each button prompts for a destination email address, then sends a single admin-only test email.
                    No subscriber records are created or changed.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {testEmailActions.map((action) => (
                    <button
                      key={action.id}
                      onClick={() => handleSendTestEmail(action.id)}
                      disabled={!!sendingTestType}
                      className="rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-all hover:border-slate-300 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-800">{action.label}</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500">{action.description}</p>
                        </div>
                        <div className="shrink-0 text-slate-400">
                          {sendingTestType === action.id ? (
                            <RefreshCw size={16} className="animate-spin" />
                          ) : (
                            <Send size={16} />
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>

                {lastTestRecipient && (
                  <p className="text-xs text-slate-500">
                    Last recipient: <span className="font-medium text-slate-700">{lastTestRecipient}</span>
                  </p>
                )}

                {testEmailResult && (
                  <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                    testEmailResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}>
                    {testEmailResult.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                    {testEmailResult.message}
                  </div>
                )}
              </div>
            )}

            {/* Subscribers Tab */}
            {activeTab === 'subscribers' && (
              <div className="space-y-5">

                {/* Stats cards */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-blue-800">{subStats?.verified ?? '—'}</p>
                    <p className="text-xs text-blue-600">Verified</p>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-amber-800">{subStats?.unverified ?? '—'}</p>
                    <p className="text-xs text-amber-600">Pending verify</p>
                  </div>
                  <div className="bg-purple-50 border border-purple-200 rounded-lg p-3 text-center">
                    <p className="text-2xl font-bold text-purple-800">{subStats?.withOds ?? '—'}</p>
                    <p className="text-xs text-purple-600">Have a practice</p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3">
                  <button
                    onClick={fetchSubscriptions}
                    className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800"
                  >
                    <RefreshCw size={12} /> Refresh
                  </button>
                  <button
                    onClick={handleExportSubscribers}
                    disabled={subscribers.length === 0}
                    className={`flex items-center gap-1 text-xs ${subscribers.length === 0 ? 'text-slate-300' : 'text-blue-600 hover:text-blue-700'}`}
                  >
                    <Download size={12} /> Export verified (.txt)
                  </button>
                </div>

                {subsError && (
                  <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                    <p className="text-sm text-amber-700">{subsError}</p>
                  </div>
                )}

                {/* Send monthly update */}
                <div className="bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-white rounded-lg border border-blue-200">
                      <Mail size={18} className="text-blue-700" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-blue-900">Send monthly update</p>
                      <p className="text-xs text-blue-800/80 mt-0.5 leading-relaxed">
                        One personalised email per verified subscriber: a link straight into their practice
                        dashboard, a one-tap AI analysis, and any active news items currently on caip.app.
                        Subscribers who also get the monthly CAIP Analysis for the same practice are skipped;
                        new sign-ups now go to the monthly CAIP Analysis.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-end gap-2">
                    <label className="flex-1">
                      <span className="block text-xs font-semibold text-slate-700 mb-1">Data update month</span>
                      <select
                        value={updateMonth}
                        onChange={(e) => { setUpdateMonth(e.target.value); setSendDryRun(null); setConfirmSend(false); setSendResult(null); }}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                      >
                        {(MONTHS_NEWEST_FIRST || []).map((m, i) => (
                          <option key={m} value={m}>{m}{i === 0 ? ' (latest)' : ''}</option>
                        ))}
                      </select>
                    </label>
                    <Calendar size={16} className="text-slate-400 mb-2.5" />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={handleLoadPreview}
                      disabled={previewLoading || !updateMonth}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-blue-300 text-blue-700 text-sm font-medium rounded-lg hover:bg-blue-50 transition-colors disabled:opacity-40"
                    >
                      <Eye size={14} /> {previewLoading ? 'Loading…' : 'Preview email'}
                    </button>
                    <button
                      onClick={handlePreviewAudience}
                      disabled={!updateMonth}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40"
                    >
                      <Users size={14} /> Check audience
                    </button>
                    <button
                      onClick={handleSendTestUpdate}
                      disabled={sendingTest || !updateMonth}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-purple-300 text-purple-700 text-sm font-medium rounded-lg hover:bg-purple-50 transition-colors disabled:opacity-40"
                    >
                      <Send size={14} /> {sendingTest ? 'Sending…' : 'Send test'}
                    </button>
                    <div className="flex-1" />
                    <button
                      onClick={handleSendMonthlyUpdate}
                      disabled={sending || !updateMonth}
                      className={`flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg shadow-sm transition-colors disabled:opacity-40 ${
                        confirmSend
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      <Send size={14} />
                      {sending
                        ? 'Sending…'
                        : confirmSend
                          ? `Confirm — Send to ${sendDryRun?.targeted ?? 'all'}`
                          : 'Send to all subscribers'}
                    </button>
                    {confirmSend && !sending && (
                      <button
                        onClick={() => { setConfirmSend(false); }}
                        className="px-3 py-2 text-xs text-slate-600 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {sendDryRun && (
                    <p className="text-xs text-blue-800">
                      <strong>{sendDryRun.targeted}</strong> verified subscriber{sendDryRun.targeted === 1 ? '' : 's'} would receive this email
                      {sendDryRun.genericVariants > 0 && <> · <strong>{sendDryRun.genericVariants}</strong> generic (no practice on file)</>}
                      {sendDryRun.skippedForAnalysis > 0 && <> · <strong>{sendDryRun.skippedForAnalysis}</strong> skipped because they get the monthly CAIP Analysis for the same practice, which carries the same news</>}.
                    </p>
                  )}

                  {testEmailResult && (
                    <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                      testEmailResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {testEmailResult.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                      {testEmailResult.message}
                    </div>
                  )}

                  {sendResult && (
                    <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                      sendResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {sendResult.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                      {sendResult.message}
                    </div>
                  )}
                </div>

                {/* Broadcasts: custom update + news-only email */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-slate-100 rounded-lg border border-slate-200">
                      <Send size={18} className="text-slate-700" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Send a broadcast</p>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Goes to every verified subscriber, using the standard CAIP.app branding, template
                        and one-click unsubscribe. Sends are staggered so nothing is dropped to rate limits.
                      </p>
                    </div>
                  </div>

                  {/* Mode switch */}
                  <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
                    {[
                      { id: 'custom-update', label: 'Custom update', icon: PenLine },
                      { id: 'news-digest', label: 'News items only', icon: Newspaper },
                    ].map(mode => {
                      const ModeIcon = mode.icon;
                      return (
                        <button
                          key={mode.id}
                          onClick={() => {
                            setBroadcastMode(mode.id);
                            setConfirmBroadcast(false);
                            setBroadcastDryRun(null);
                            setBroadcastResult(null);
                          }}
                          className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                            broadcastMode === mode.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-800'
                          }`}
                        >
                          <ModeIcon size={14} /> {mode.label}
                        </button>
                      );
                    })}
                  </div>

                  {broadcastMode === 'custom-update' ? (
                    <div className="space-y-3">
                      <label className="block">
                        <span className="block text-xs font-semibold text-slate-700 mb-1">Headline</span>
                        <input
                          type="text"
                          value={broadcastForm.heading}
                          onChange={(e) => { setBroadcastForm(f => ({ ...f, heading: e.target.value })); setConfirmBroadcast(false); }}
                          placeholder="e.g. New workforce comparison tools are live"
                          maxLength={140}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-xs font-semibold text-slate-700 mb-1">Body</span>
                        <textarea
                          value={broadcastForm.bodyText}
                          onChange={(e) => { setBroadcastForm(f => ({ ...f, bodyText: e.target.value })); setConfirmBroadcast(false); }}
                          placeholder="Write the email body. Leave a blank line between paragraphs."
                          rows={6}
                          maxLength={20000}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </label>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <label className="block">
                          <span className="block text-xs font-semibold text-slate-700 mb-1">Button label <span className="font-normal text-slate-400">(optional)</span></span>
                          <input
                            type="text"
                            value={broadcastForm.ctaLabel}
                            onChange={(e) => setBroadcastForm(f => ({ ...f, ctaLabel: e.target.value }))}
                            placeholder="Open CAIP Analytics"
                            maxLength={60}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-xs font-semibold text-slate-700 mb-1">Button link <span className="font-normal text-slate-400">(defaults to caip.app)</span></span>
                          <input
                            type="url"
                            value={broadcastForm.ctaUrl}
                            onChange={(e) => setBroadcastForm(f => ({ ...f, ctaUrl: e.target.value }))}
                            placeholder="https://caip.app"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <label className="block">
                        <span className="block text-xs font-semibold text-slate-700 mb-1">Headline <span className="font-normal text-slate-400">(optional)</span></span>
                        <input
                          type="text"
                          value={broadcastForm.heading}
                          onChange={(e) => setBroadcastForm(f => ({ ...f, heading: e.target.value }))}
                          placeholder="What's new on CAIP.app"
                          maxLength={140}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-xs font-semibold text-slate-700 mb-1">Intro <span className="font-normal text-slate-400">(optional)</span></span>
                        <textarea
                          value={broadcastForm.intro}
                          onChange={(e) => setBroadcastForm(f => ({ ...f, intro: e.target.value }))}
                          placeholder="A line or two before the news items."
                          rows={2}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                      </label>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs font-semibold text-slate-700">
                            Include news items ({broadcastNewsIds.length} selected)
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => setBroadcastNewsIds(newsItems.filter(n => n.active).map(n => n.id))}
                              className="text-xs text-blue-600 hover:text-blue-700"
                            >
                              Select all active
                            </button>
                            <button
                              onClick={() => setBroadcastNewsIds([])}
                              className="text-xs text-slate-500 hover:text-slate-700"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                        {newsItems.length === 0 ? (
                          <p className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-300 rounded-lg">
                            No news items yet — create one on the News tab first.
                          </p>
                        ) : (
                          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                            {newsItems.map(item => (
                              <label
                                key={item.id}
                                className="flex items-start gap-2.5 p-2.5 hover:bg-slate-50 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={broadcastNewsIds.includes(item.id)}
                                  onChange={() => toggleBroadcastNewsId(item.id)}
                                  className="mt-0.5 rounded border-slate-300"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-1.5">
                                    <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${item.active ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                    <span className="text-xs font-semibold text-slate-800 truncate">{item.headline}</span>
                                    {!item.active && <span className="text-[10px] text-slate-400 shrink-0">(inactive)</span>}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 line-clamp-2 mt-0.5">{item.body}</span>
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <label className="block">
                    <span className="block text-xs font-semibold text-slate-700 mb-1">
                      Subject line <span className="font-normal text-slate-400">(optional — a sensible default is used)</span>
                    </span>
                    <input
                      type="text"
                      value={broadcastForm.subject}
                      onChange={(e) => setBroadcastForm(f => ({ ...f, subject: e.target.value }))}
                      placeholder={broadcastMode === 'custom-update' ? 'CAIP.app Update — …' : "What's new on CAIP.app"}
                      maxLength={180}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={handleBroadcastPreview}
                      disabled={!broadcastReady || Boolean(broadcastBusy)}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-blue-300 text-blue-700 text-sm font-medium rounded-lg hover:bg-blue-50 transition-colors disabled:opacity-40"
                    >
                      <Eye size={14} /> {broadcastBusy === 'preview' ? 'Loading…' : 'Preview'}
                    </button>
                    <button
                      onClick={handleBroadcastAudience}
                      disabled={Boolean(broadcastBusy)}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-40"
                    >
                      <Users size={14} /> Check audience
                    </button>
                    <button
                      onClick={handleBroadcastTest}
                      disabled={!broadcastReady || Boolean(broadcastBusy)}
                      className="flex items-center gap-1.5 px-3 py-2 bg-white border border-purple-300 text-purple-700 text-sm font-medium rounded-lg hover:bg-purple-50 transition-colors disabled:opacity-40"
                    >
                      <Send size={14} /> {broadcastBusy === 'test' ? 'Sending…' : 'Send test'}
                    </button>
                    <div className="flex-1" />
                    <button
                      onClick={handleBroadcastSend}
                      disabled={!broadcastReady || broadcastSending || Boolean(broadcastBusy)}
                      className={`flex items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-lg shadow-sm transition-colors disabled:opacity-40 ${
                        confirmBroadcast ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-slate-800 text-white hover:bg-slate-900'
                      }`}
                    >
                      <Send size={14} />
                      {broadcastSending
                        ? 'Sending…'
                        : confirmBroadcast
                          ? `Confirm — Send to ${broadcastDryRun?.targeted ?? subStats?.verified ?? 'all'}`
                          : 'Send to all subscribers'}
                    </button>
                    {confirmBroadcast && !broadcastSending && (
                      <button
                        onClick={() => setConfirmBroadcast(false)}
                        className="px-3 py-2 text-xs text-slate-600 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {broadcastDryRun && (
                    <p className="text-xs text-slate-700">
                      <strong>{broadcastDryRun.targeted}</strong> verified subscriber{broadcastDryRun.targeted === 1 ? '' : 's'} would receive this email.
                    </p>
                  )}

                  {broadcastResult && (
                    <div className={`flex items-center gap-2 text-xs p-2 rounded-lg ${
                      broadcastResult.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                    }`}>
                      {broadcastResult.type === 'success' ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                      {broadcastResult.message}
                    </div>
                  )}
                </div>

                {/* Dispatch history */}
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-2">Recent dispatches</p>
                  {subsLoading ? (
                    <p className="text-sm text-slate-500 py-4 text-center">Loading…</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-slate-100 text-slate-600">
                          <tr>
                            <th className="text-left px-3 py-2">When</th>
                            <th className="text-left px-3 py-2">Type</th>
                            <th className="text-left px-3 py-2">Detail</th>
                            <th className="text-right px-3 py-2">Sent</th>
                            <th className="text-right px-3 py-2">Failed</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dispatches.length === 0 && (
                            <tr><td colSpan={5} className="px-3 py-4 text-slate-500 text-center">No dispatches yet.</td></tr>
                          )}
                          {dispatches.map(d => (
                            <tr key={d.id} className="border-t border-slate-100">
                              <td className="px-3 py-2 text-slate-500">{formatTimestamp(d.createdAt)}</td>
                              <td className="px-3 py-2 text-slate-700">{d.type}</td>
                              <td className="px-3 py-2 text-slate-600">
                                {d.type === 'news-blast'
                                  ? (d.newsId || '—')
                                  : `${d.dataset || ''}${d.month ? ` · ${d.month}` : ''}${d.odsCode ? ` · ${d.odsCode}` : ''}`}
                              </td>
                              <td className="px-3 py-2 text-right text-emerald-700 font-medium">{d.emailsSent ?? 0}</td>
                              <td className={`px-3 py-2 text-right font-medium ${d.emailsFailed > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                                {d.emailsFailed ?? 0}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Subscribers table */}
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-2">All subscribers ({subscribers.length})</p>
                  <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-slate-600">
                        <tr>
                          <th className="text-left px-3 py-2">Email</th>
                          <th className="text-left px-3 py-2">Status</th>
                          <th className="text-left px-3 py-2">Practice</th>
                          <th className="text-left px-3 py-2">ODS</th>
                          <th className="text-left px-3 py-2">Source</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subscribers.length === 0 && (
                          <tr><td colSpan={5} className="px-3 py-4 text-slate-500 text-center">No subscribers yet.</td></tr>
                        )}
                        {subscribers.map(s => (
                          <tr key={s.id} className="border-t border-slate-100">
                            <td className="px-3 py-2 text-slate-800">{s.email}</td>
                            <td className="px-3 py-2">
                              {s.verified
                                ? <span className="text-emerald-700">Verified</span>
                                : <span className="text-amber-700">Pending</span>}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{s.practiceName || '—'}</td>
                            <td className="px-3 py-2 text-slate-600 font-mono">{s.odsCode || '—'}</td>
                            <td className="px-3 py-2 text-slate-500">{s.signupSource || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Testimonials Tab */}
            {activeTab === 'testimonials' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-slate-600">
                    {testimonials.length} testimonial{testimonials.length === 1 ? '' : 's'} ·{' '}
                    {testimonials.filter(t => t.displayConsent).length} cleared for public display
                  </p>
                  <button
                    onClick={fetchTestimonials}
                    className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-800"
                  >
                    <RefreshCw size={12} />
                    Refresh
                  </button>
                </div>

                {testimonialsError && (
                  <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                    <AlertCircle size={16} />
                    {testimonialsError}
                  </div>
                )}

                {testimonialsLoading ? (
                  <p className="text-sm text-slate-500 py-6 text-center">Loading…</p>
                ) : testimonials.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No testimonials submitted yet.</p>
                ) : (
                  <div className="space-y-3 max-h-[28rem] overflow-y-auto">
                    {testimonials.map(t => (
                      <div key={t.id} className="border border-slate-200 rounded-lg p-4 bg-white">
                        <div className="flex items-center justify-between gap-3 mb-2">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map(v => (
                              <Star
                                key={v}
                                size={15}
                                className={v <= (t.stars || 0) ? 'text-amber-400' : 'text-slate-300'}
                                fill={v <= (t.stars || 0) ? 'currentColor' : 'none'}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            {t.displayConsent ? (
                              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                Public OK
                              </span>
                            ) : (
                              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                Private
                              </span>
                            )}
                            <span className="text-xs text-slate-400">{formatTimestamp(t.createdAt)}</span>
                          </div>
                        </div>
                        <p className="text-sm text-slate-700 whitespace-pre-wrap">{t.text}</p>
                        {(t.name || t.role) && (
                          <p className="text-xs text-slate-500 mt-2">
                            — {[t.name, t.role].filter(Boolean).join(', ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {authed && templateCreatorLoaded && (
        <Suspense fallback={showTemplateCreator ? <div role="status" className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 text-white">Loading template creator…</div> : null}>
          <SystmOneTemplateCreator isOpen={showTemplateCreator} onClose={closeTemplateCreator} />
        </Suspense>
      )}

      {/* Email preview modal */}
      {(previewHtml || previewError) && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm"
          onClick={handleClosePreview}
        >
          <div
            className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-5 py-3 border-b border-slate-200">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Preview</p>
                <p className="text-sm font-bold text-slate-900 truncate">{previewSubject || updateMonth}</p>
                {previewMeta && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sample practice: Riverside Medical Centre (C84025) · {previewMeta.newsItemsIncluded} active news item{previewMeta.newsItemsIncluded === 1 ? '' : 's'}
                  </p>
                )}
              </div>
              <button
                onClick={handleClosePreview}
                className="shrink-0 text-slate-400 hover:text-slate-600 transition-colors"
                aria-label="Close preview"
              >
                <X size={22} />
              </button>
            </div>
            <div className="flex-1 overflow-hidden bg-slate-100">
              {previewError ? (
                <div className="p-6">
                  <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg">
                    <AlertCircle size={16} className="text-red-600 mt-0.5 shrink-0" />
                    <p className="text-sm text-red-800">{previewError}</p>
                  </div>
                </div>
              ) : (
                <iframe
                  title="Email preview"
                  srcDoc={previewHtml}
                  sandbox=""
                  className="w-full h-[70vh] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPage;
