// Tells the team when an analysis could not be generated. The visitor only sees a
// general apology: a quota, a key or a model is nothing they can act on.

import process from 'node:process';
import { isEmailConfigured } from './sendEmail.js';

const RECIPIENT = 'jason.gomez@nhs.net';

// An exhausted quota makes every request fail. Each server sends one email about
// the same problem in this time; all of them are in the logs.
const QUIET_MINUTES = 15;
const lastSent = new Map();

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const oneLine = (value) => String(value).replace(/[\r\n]+/g, ' ').trim();

/**
 * `problem` is `{ stage, status, code, detail }`, and `practice` what was being
 * analysed. Never throws: the visitor's answer does not depend on this.
 */
export async function alertTeam({ problem, practice, model, requestId, send }) {
  const { stage, status, code, detail } = problem;
  console.error(`An analysis failed at ${stage} (${code || status || 'no code'}): ${detail}`);
  const key = `${stage}:${code || status}`;
  if (Date.now() - (lastSent.get(key) ?? 0) < QUIET_MINUTES * 60_000) return;
  if (!isEmailConfigured()) return;
  lastSent.set(key, Date.now());

  const rows = Object.entries({
    'Time (UTC)': new Date().toISOString(),
    Stage: stage,
    'HTTP status': status,
    'Error code': code,
    Model: model,
    Practice: practice.practiceName,
    'ODS code': practice.odsCode,
    PCN: practice.pcnName,
    ICB: practice.icbName,
    'Month analysed': practice.month,
    'Vercel request ID': requestId,
    Deployment: process.env.VERCEL_ENV,
  }).filter(([, value]) => value).map(([label, value]) => `
    <tr>
      <th style="text-align:left;padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#334155;white-space:nowrap;">${label}</th>
      <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(value)}</td>
    </tr>`).join('');
  const name = practice.practiceName || practice.odsCode;

  try {
    await send({
      to: RECIPIENT,
      subject: oneLine(`[CAIP.app] AI analysis failed - ${code || status || stage} - ${name}`).slice(0, 180),
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a;">
          <h2 style="margin:0 0 16px;color:#005eb8;">CAIP.app AI Analysis Failure</h2>
          <p style="margin:0 0 16px;color:#475569;">
            A user tried to generate a CAIP AI analysis for
            <strong>${escapeHtml(name)}</strong> and it failed.
            They were shown a generic error telling them the team have been notified.
          </p>
          <table style="border-collapse:collapse;margin-bottom:18px;">${rows}</table>
          <h3 style="margin:18px 0 8px;color:#1e293b;">Error returned</h3>
          <div style="white-space:pre-wrap;border:1px solid #e2e8f0;border-radius:8px;padding:12px;background:#f8fafc;color:#0f172a;font-family:Consolas,monospace;font-size:13px;">${escapeHtml(detail)}</div>
          <p style="margin:18px 0 0;font-size:12px;color:#94a3b8;">
            Further alerts for this same error are suppressed for ${QUIET_MINUTES} minutes.
            All failures are logged in the Vercel function logs.
          </p>
        </div>`,
    });
  } catch (error) {
    console.error('The team was not told about a failed analysis:', error.message);
  }
}
