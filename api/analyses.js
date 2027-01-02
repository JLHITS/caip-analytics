// The analysis that the page of a practice or PCN shows, and the month before's
// if that was kept.
//
//   GET /api/analyses?odsCode=A81002&month=October%202026

import { ENTITY_CODE_PATTERN, monthDate } from './_lib/caipAnalyses.js';
import { analysesFor } from './_lib/caipAnalysisIndex.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const { odsCode, month } = req.query;
  if (!ENTITY_CODE_PATTERN.test(odsCode) || !monthDate(month)) {
    return res.status(400).json({ error: 'Choose a practice and a month.' });
  }
  try {
    return res.status(200).json(await analysesFor(odsCode, month));
  } catch (error) {
    console.error('The saved analyses could not be read:', error);
    return res.status(503).json({ error: 'Saved analyses can’t be opened right now. Please try again in a moment.' });
  }
}
