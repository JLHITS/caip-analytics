import { mainMenu, wordCount } from './pageStructure.js';
import { TOPIC_BY_ID, linkTopics, pathWords } from './topics.js';
import { normalizeUrlKey } from './urlSafety.js';

// Answers the questions the criteria ask of a crawled website: which page is
// about a task, what a section says, what is linked from where, and whether
// enough was read to say that something is missing.

// Below these, a page was probably drawn by a script the inspector cannot run.
const MIN_HOMEPAGE_LINKS = 12;
const MIN_HOMEPAGE_WORDS = 60;
const MIN_PAGES_FOR_ABSENCE = 4;
// Without a readable menu, this many other links are needed to trust the crawl.
const MIN_LINKS_WITHOUT_MENU = 30;
const MIN_SENTENCE_WORDS = 5;
const TOP_OF_PAGE = 1 / 3;
// A very long homepage still starts with its quick links.
const FIRST_LINKS = 8;

const NEGATED = /\b(?:no longer|not (?:currently )?(?:available|offer(?:ed|ing)?|provide[ds]?|accept(?:ed|ing)?|able)|(?:do|does|is|are|can|will)(?:n['’]t| not) (?:currently )?(?:offer|provide|accept|available|have|do)|cannot (?:offer|provide|accept)|unavailable|suspended|discontinued|switched off)\b/i;
const PHONE_NUMBER = /(?:\+44\s?|\b0)\d(?:[\s-]?\d){8,10}\b/;

const key = (value) => {
  try {
    return normalizeUrlKey(value);
  } catch {
    return '';
  }
};
const squash = (value, max = 220) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

export function sentencesOf(text) {
  return String(text || '').split(/(?<=[.!?])\s+|\n+/).map((value) => value.trim()).filter(Boolean);
}

export const hasPhoneNumber = (text) => PHONE_NUMBER.test(String(text || ''));

export class SiteModel {
  constructor(crawl = {}) {
    this.crawl = crawl;
    this.pages = crawl.pages || [];
    this.home = this.pages[0] || { links: [], sections: [], blocks: [], menus: [], metrics: {} };
    this.pageByKey = new Map(this.pages.map((page) => [key(page.url), page]));
    this.links = this.pages.flatMap((page) => (page.links || []).map((link) => ({ ...link, page })));
    this.externalChecks = crawl.externalChecks || [];
    // A site map lists every page by name, so it would "mention" everything.
    this.contentPages = this.pages.filter((page) => !/site-?map/i.test(new URL(page.url).pathname));
    this.menu = mainMenu(this.home.menus);
    this.#readLinkedTopics();
  }

  #readLinkedTopics() {
    this.topicsByTarget = new Map();
    for (const link of this.links) {
      if (!link.sameSite || !link.label) continue;
      const target = key(link.url);
      const topics = this.topicsByTarget.get(target) || new Set();
      for (const topic of linkTopics(link.label)) topics.add(topic);
      this.topicsByTarget.set(target, topics);
    }
  }

  /** Whether this crawl saw enough of the site for "not found" to mean "missing". */
  get readable() {
    const recovered = /recovered|challenge|verification/i.test(this.crawl.stoppedReason || '');
    const links = (this.home.links || []).filter((link) => link.sameSite).length;
    const words = this.home.metrics?.wordCount || 0;
    if (recovered) return { ok: false, reason: 'The website blocked automatic reading, so only part of it was seen.' };
    if (links < MIN_HOMEPAGE_LINKS || words < MIN_HOMEPAGE_WORDS) {
      return { ok: false, reason: 'Most of the homepage is drawn by scripts the inspector cannot run.' };
    }
    if (!this.menu && links < MIN_LINKS_WITHOUT_MENU) {
      return { ok: false, reason: 'The main menu could not be read from the page code, so some pages may have been missed.' };
    }
    if (this.pages.length < MIN_PAGES_FOR_ABSENCE) {
      return { ok: false, reason: `Only ${this.pages.length} page${this.pages.length === 1 ? '' : 's'} could be read.` };
    }
    return { ok: true, reason: '' };
  }

  // ---- Menu and homepage -------------------------------------------------

  topMenuItems() {
    return (this.menu?.items || []).filter((item) => item.depth === 1);
  }

  menuItem(topic, { topLevelOnly = false } = {}) {
    return (this.menu?.items || []).find((item) => (
      (!topLevelOnly || item.depth === 1) && linkTopics(item.label).includes(topic)
    )) || null;
  }

  /** Links in the body of the homepage, not in its menu, header or footer. */
  homeBodyLink(topic, { top = false } = {}) {
    return (this.home.links || []).find((link) => (
      link.region === 'main' && !link.hidden && link.topics.includes(topic)
      && (!top || link.position <= TOP_OF_PAGE || link.mainIndex < FIRST_LINKS)
    )) || null;
  }

  homeLink(topic) {
    return (this.home.links || []).find((link) => link.topics.includes(topic)) || null;
  }

  // ---- Pages about a topic -----------------------------------------------

  topicScore(page, topicId) {
    const { title } = TOPIC_BY_ID[topicId];
    const h1 = (page.headings || []).filter((heading) => heading.level === 1).map((heading) => heading.text).join(' ');
    const path = new URL(page.url).pathname;
    const last = pathWords(path.split('/').filter(Boolean).at(-1));
    let score = 0;
    if (title.test(h1)) score += 5;
    if (title.test(last)) score += 4;
    if (title.test(String(page.title || '').split(/\s+[|–—:»·-]\s+/)[0])) score += 2;
    if (this.topicsByTarget.get(key(page.url))?.has(topicId)) score += 3;
    if (!score) return 0;
    // The plainest heading wins: "Appointments" over "Missed appointments policy".
    score -= Math.min(2, Math.max(0, wordCount(h1) - 2) * 0.25);
    return score - Math.min(1.5, path.split('/').filter(Boolean).length * 0.3);
  }

  topicPages(topicId, minimum = 2) {
    return this.pages.slice(1)
      .map((page) => ({ page, score: this.topicScore(page, topicId) }))
      .filter((item) => item.score >= minimum)
      .sort((left, right) => right.score - left.score)
      .map((item) => item.page);
  }

  topicPage(topicId) {
    return this.topicPages(topicId)[0] || null;
  }

  pageFor(url) {
    return this.pageByKey.get(key(url)) || null;
  }

  /** A link that names the topic but leads somewhere the inspector did not read. */
  unreadLink(topicIds) {
    // With the practice's own page read, another company's page on the same
    // subject (a map provider's privacy policy, say) is not where the answer is.
    const ids = [topicIds].flat();
    const answeredHere = new Set(ids.filter((id) => this.topicPage(id)));
    return this.links.find((link) => (
      ids.some((id) => TOPIC_BY_ID[id].match.test(link.label || '') && (link.sameSite || !answeredHere.has(id)))
      && (link.document || !link.sameSite || !this.pageByKey.has(key(link.url)))
      && !(link.sameSite && !link.document && this.#redirectedTo(link))
    )) || null;
  }

  // A page reached through a redirect is stored under its final address.
  #redirectedTo(link) {
    const attempted = (this.crawl.attempted || []).some((url) => key(url) === key(link.url));
    const failed = (this.crawl.failures || []).some((failure) => key(failure.url) === key(link.url));
    return attempted && !failed;
  }

  // ---- Sections and wording ----------------------------------------------

  /** Headed sections, each with everything beneath it, whose heading matches. */
  sections(pages, pattern) {
    const found = [];
    for (const page of [pages].flat().filter(Boolean)) {
      const all = page.sections || [];
      all.forEach((section, index) => {
        if (!section.heading || !pattern.test(section.heading)) return;
        const parts = [section];
        for (let next = index + 1; next < all.length && all[next].level > section.level; next += 1) parts.push(all[next]);
        found.push({
          page,
          heading: section.heading,
          text: parts.map((part, position) => `${position ? `${part.heading}\n` : ''}${part.text}`).join('\n'),
          links: parts.flatMap((part) => part.links).map((position) => page.links[position]).filter(Boolean),
        });
      });
    }
    return found;
  }

  /**
   * The first sentence that matches and is not saying the thing is unavailable.
   * Full sentences are preferred to breadcrumbs and one-word list items.
   * `except` rejects sentences that use the same words about something else.
   */
  says(pages, pattern, { except = null } = {}) {
    const accepted = (text) => pattern.test(text) && !NEGATED.test(text) && !except?.test(text);
    let brief = null;
    for (const page of [pages ?? this.contentPages].flat().filter(Boolean)) {
      for (const block of page.blocks || []) {
        if (block.region === 'nav' || !pattern.test(block.text)) continue;
        const sentence = sentencesOf(block.text).find(accepted) || (accepted(block.text) ? block.text : null);
        if (!sentence) continue;
        if (block.region === 'main' && wordCount(sentence) >= MIN_SENTENCE_WORDS) return { page, quote: squash(sentence) };
        brief ||= { page, quote: squash(sentence) };
      }
      const heading = (page.sections || []).find((section) => accepted(section.heading));
      if (heading) brief ||= { page, quote: squash(heading.text ? `${heading.heading}: ${heading.text}` : heading.heading) };
    }
    return brief;
  }

  bodyLinks(page, test) {
    return (page?.links || []).filter((link) => link.region === 'main' && !link.hidden && test(link));
  }

  mainBlocks(page) {
    return (page?.blocks || []).filter((block) => block.region === 'main' && block.tag !== 'button' && block.tag !== 'label');
  }

  mainWords(page) {
    return this.mainBlocks(page).reduce((sum, block) => sum + block.words, 0);
  }
}

/**
 * Reading grade by the Automated Readability Index, the formula behind the
 * Hemingway score NHS England asks auditors to use. Menus, headings and short
 * fragments are left out because they are not sentences.
 */
export function readingGrade(blocks) {
  let characters = 0;
  let words = 0;
  let sentences = 0;
  for (const block of blocks) {
    for (const sentence of sentencesOf(block.text)) {
      const tokens = sentence.match(/[\p{L}\p{N}'’-]+/gu) || [];
      if (tokens.length < 5) continue;
      words += tokens.length;
      sentences += 1;
      characters += tokens.join('').replace(/['’-]/g, '').length;
    }
  }
  if (words < 60 || sentences < 4) return null;
  return {
    grade: Math.max(1, Math.round(4.71 * (characters / words) + 0.5 * (words / sentences) - 21.43)),
    words,
    sentences,
  };
}

export { squash };
