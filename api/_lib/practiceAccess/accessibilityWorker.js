import { parentPort } from 'node:worker_threads';
import { JSDOM } from 'jsdom';
import axe from 'axe-core';
import {
  buildUnableAccessibilityResult,
  summarizeAxeResults,
} from './accessibilityResults.js';

const AXE_OPTIONS = Object.freeze({
  resultTypes: ['violations', 'incomplete', 'passes'],
  rules: {
    'color-contrast': { enabled: false },
    'link-in-text-block': { enabled: false },
    'meta-refresh': { enabled: false },
  },
});

async function auditInWorker(message) {
  let dom;
  try {
    dom = new JSDOM(String(message?.html || ''), {
      url: String(message?.pageUrl || ''),
      runScripts: 'outside-only',
      pretendToBeVisual: false,
    });
    if (dom.window.document.getElementsByTagName('*').length > Number(message?.maxDomElements)) {
      return buildUnableAccessibilityResult(
        `The page exceeded the ${message.maxDomElements}-element static accessibility DOM limit.`,
        'accessibility_dom_limit',
      );
    }

    dom.window.eval(message?.axeSource || axe.source);
    if (!dom.window.axe || typeof dom.window.axe.run !== 'function') {
      throw new TypeError('The accessibility engine did not initialise correctly.');
    }
    return summarizeAxeResults(await dom.window.axe.run(dom.window.document, AXE_OPTIONS));
  } catch (error) {
    return buildUnableAccessibilityResult(
      error?.message || 'Static accessibility checks could not run.',
      error?.code || 'accessibility_worker_failed',
    );
  } finally {
    dom?.window?.close();
  }
}

parentPort?.on('message', async (message) => {
  if (message?.type !== 'audit') return;
  const result = await auditInWorker(message);
  parentPort.postMessage({ type: 'result', id: message.id, result });
});

parentPort?.postMessage({ type: 'ready' });
