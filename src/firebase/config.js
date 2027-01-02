// Google Analytics, which is run through Firebase. Nothing else here uses Firebase.

import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, logEvent } from 'firebase/analytics';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

const MOST_WAITING = 100;
let analytics = null;
// Events from before Analytics has started. Null once it has, or if it never will.
// Firebase can look up the measurement ID from the app ID, so that one may be missing.
let waiting = firebaseConfig.appId ? [] : null;

if (waiting) {
  isSupported().then((supported) => {
    if (!supported) return;
    analytics = getAnalytics(initializeApp(firebaseConfig));
    waiting.forEach(([eventName, params]) => logEvent(analytics, eventName, params));
  }).catch(() => {}).finally(() => { waiting = null; });
}

export const trackEvent = (eventName, params = {}) => {
  if (analytics) logEvent(analytics, eventName, params);
  else if (waiting && waiting.length < MOST_WAITING) waiting.push([eventName, { ...params }]);
};

// Pre-defined tracking functions for common events
export const trackPageView = (pageName) => trackEvent('page_view', { page_name: pageName });
export const trackDataSourceSelected = (source) => trackEvent('data_source_selected', { source });
export const trackTabView = (tab, subTab = null) => trackEvent('tab_view', { tab, sub_tab: subTab });
export const trackPracticeLookup = (odsCode, source) => trackEvent('practice_lookup', { ods_code: odsCode, source });
export const trackExport = (type) => trackEvent('export', { type });
export const trackImport = () => trackEvent('import_dashboard');
export const trackDisclaimerAccepted = () => trackEvent('disclaimer_accepted');
export const trackShareCreated = (type) => trackEvent('share_created', { type });
export const trackNationalAIAnalysis = (odsCode) => trackEvent('national_ai_analysis_requested', { ods_code: odsCode });
export const trackCoffeeClick = (source) => trackEvent('coffee_click', { source });
