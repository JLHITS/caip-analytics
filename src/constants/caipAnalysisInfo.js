/**
 * Shared copy explaining what CAIP Analysis actually is.
 *
 * Used in two places that must not drift apart: the consent modal shown before
 * the first run, and the "More info about this analysis" tooltip on the
 * generate banner.
 */

export const CAIP_ANALYSIS_INFO_HEADING = 'More than a generic AI summary';

export const CAIP_ANALYSIS_INFO_PARAGRAPHS = Object.freeze([
  'This is not simply your data handed to an AI to interpret however it sees fit.',
  'The analysis runs on a specialised, curated prompt written and refined by the CAIP team '
    + 'across many rounds of testing, built on real-world access improvement experience in '
    + 'general practice.',
  'It tells the model which benchmarks and thresholds matter, how to read them against '
    + 'national comparators, and which improvement actions are worth suggesting — so you get '
    + 'guidance grounded in what actually works in practice, not the model’s own guesswork.',
]);

/** Single-string form for plain-text contexts such as native title attributes. */
export const CAIP_ANALYSIS_INFO_TEXT = CAIP_ANALYSIS_INFO_PARAGRAPHS.join(' ');
