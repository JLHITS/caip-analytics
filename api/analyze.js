// Writes the analysis of a practice or PCN, or answers with the one already saved.
//
//   POST /api/analyze { odsCode, month }

import { isFromThisSite } from './_lib/auth/guards.js';
import { ENTITY_CODE_PATTERN, monthDate } from './_lib/caipAnalyses.js';
import { publicAnalysis } from './_lib/caipAnalysisIndex.js';
import { AnalysisError, createAnalysisWriter } from './_lib/caipAnalysisWriter.js';
import { getDb } from './_lib/db/client.js';
import { visitorKey } from './_lib/rateLimits.js';

export function createAnalyzeHandler({ analysisFor = createAnalysisWriter() } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
    const { odsCode, month } = req.body || {};
    if (!ENTITY_CODE_PATTERN.test(odsCode) || !monthDate(month)) {
      return res.status(400).json({ error: 'Please reload the page, then generate the analysis again.' });
    }
    try {
      const analysis = await analysisFor(getDb(), {
        odsCode, month, visitor: visitorKey(req), requestId: req.headers['x-vercel-id'],
      });
      return res.status(200).json({ analysis: publicAnalysis(analysis) });
    } catch (error) {
      if (error instanceof AnalysisError) return res.status(error.status).json({ error: error.message });
      console.error('An analysis request failed:', error);
      return res.status(503).json({ error: 'Something went wrong on our side. Please try again in a moment.' });
    }
  };
}

export default createAnalyzeHandler();
