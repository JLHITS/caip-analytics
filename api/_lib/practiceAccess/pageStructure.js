import { normalizeDiscoveredUrl, isSameWebsite } from './urlSafety.js';
import { linkTopics, onlineConsultationSupplier } from './topics.js';

// Reads the parts of a page a person notices: the main menu, what sits near the
// top, the headings, and the words and links under each one. It works on the
// published HTML only, so anything a script adds later is invisible here and
// the audit must treat a nearly empty page as "unread", not as "missing".

const MAX_LINKS = 500;
const MAX_SECTIONS = 150;
const MAX_BLOCKS = 900;
const MAX_BLOCK_CHARS = 4_000;
const MAX_DEPTH = 300;
const IMAGE_SPACE = 60;

const SKIPPED_TAGS = new Set([
  'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'svg', 'canvas', 'head', 'select', 'datalist',
]);
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'button', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'header', 'hr', 'label', 'legend', 'li', 'main', 'nav', 'ol', 'p', 'pre',
  'section', 'summary', 'table', 'tbody', 'tfoot', 'thead', 'tr', 'ul',
]);
const CELL_TAGS = new Set(['td', 'th']);
const HEADING_TAG = /^h[1-6]$/;
const BOLD_TAGS = new Set(['b', 'strong']);

const HEADER_TOKEN = /^(?:site-?|global-?|main-?|top-?)?header$|^(?:site-?header|masthead|header-?(?:wrap(?:per)?|container|main|top|inner))$/i;
const FOOTER_TOKEN = /^(?:site-?|global-?|main-?|page-?)?footer$|^(?:site-?footer|colophon|footer-?(?:wrap(?:per)?|container|main|top|bottom|inner|widgets?))$/i;
const NAV_TOKEN = /^(?:main|primary|site|top|header|mega|nav)?-?_?(?:nav|navbar|navigation|menu|mainmenu|megamenu)(?:-?_?(?:main|primary|wrapper|container|list))?$/i;
const MENU_TOKEN = /(?:^|[-_])(?:nav|navbar|navigation|menu|mega-?menu)(?:$|[-_])/i;
const NOT_A_MENU = /item|sub-?menu|link|toggle|button|search|footer|icon/i;
const MINOR_NAV = /bread-?crumb|pagination|pager|skip|social|share|language|translate|a-?to-?z|in-?page|contents|toc\b|footer|pagenav/i;
const ACCORDION_TOKEN = /accordion.*(?:title|header|heading|button|toggle|trigger)|(?:toggle|faq|collapse|expander)-?(?:title|header|heading|question)|(?:^|-)faq-question|elementor-tab-title/i;
const COLLAPSED_TOKEN = /(?:^|[-_])(?:collapse|collapsed|modal|popup|overlay|off-?canvas|dropdown|drawer|slideout|hidden|toggle)(?:[-_]|$)/i;

const COOKIE_TOKEN = /^(?:cookie|cmplz|cky-|onetrust|ot-sdk|moove_gdpr|gdpr|cc-window|cybotcookiebot|consent)/i;
const COOKIE_TOOLS = [
  ['Cookiebot', /cookiebot/i], ['OneTrust', /onetrust|cookielaw\.org/i], ['CookieYes', /cookieyes|cookie-law-info|\bcky-/i],
  ['Complianz', /complianz|cmplz/i], ['Civic Cookie Control', /civiccomputing|cookieControl|civicuk/i],
  ['Moove GDPR Cookie Compliance', /moove[_-]gdpr/i], ['Cookie Notice', /cookie-notice/i], ['Termly', /termly\.io/i],
  ['iubenda', /iubenda/i], ['Osano', /osano|cc-window/i], ['Usercentrics', /usercentrics/i], ['CookieFirst', /cookiefirst/i],
  ['Klaro', /klaro(?:\.min)?\.js/i], ['a cookie banner', /cookie-?(?:banner|bar|popup|consent|modal|message)/i],
];
const POPUP_TOOLS = [
  ['Popup Maker', /popup-maker|\bpum-overlay|\bpopmake-/i], ['an Elementor pop-up', /data-elementor-type="popup"/i],
  ['Popup Builder', /sgpb-popup|popup-builder/i], ['Hustle', /hustle-popup/i], ['OptinMonster', /optinmonster|optmnstr/i],
];
const WIDGET_TOOLS = [
  ['a Tawk chat box', /embed\.tawk\.to/i], ['a LiveChat box', /livechatinc\.com/i], ['an Intercom chat box', /widget\.intercom\.io/i],
  ['a Crisp chat box', /client\.crisp\.chat/i], ['a Zendesk chat box', /static\.zdassets\.com/i], ['a Tidio chat box', /code\.tidio\.co/i],
  ['an eConsult banner', /econsult[^"'\s>]*(?:banner|widget|embed)[^"'\s>]*|webgp\.com\/[^"'\s>]*\.js/i],
  ['an online consultation banner', /(?:accurx|klinik|patchs|askmygp|engage(?:consult|health)|footfall)[^"'\s>]*(?:banner|widget|embed|launcher)[^"'\s>]*/i],
];

const NHS_COMPONENT = /^nhsuk-(header|footer|card|button|details|expander|care-card|warning-callout|action-link|inset-text|do-dont-list|hero|promo|contents-list|breadcrumb|back-link|summary-list|table|tag|panel|review-date|form-group|skip-link|images?|tabs|notification-banner|list-panel|nav-a-z|image)(?:--|__|$)/;
const NHS_BLUE = /#005eb8\b|#003087\b|#0072ce\b|rgba?\(\s*0\s*,\s*94\s*,\s*184\b|rgba?\(\s*0\s*,\s*48\s*,\s*135\b|rgba?\(\s*0\s*,\s*114\s*,\s*206\b/i;
const NHS_STYLESHEET = /nhsuk[^"'\s]*\.css|nhsuk-frontend/i;

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const attribute = (node, name) => node?.attribs?.[name] ?? '';
const tokensOf = (node) => `${attribute(node, 'class')} ${attribute(node, 'id')}`.split(/\s+/).filter(Boolean);
const hasToken = (node, pattern) => tokensOf(node).some((token) => pattern.test(token));
const firstTool = (tools, html) => tools.find(([, pattern]) => pattern.test(html))?.[0] || null;
export const wordCount = (value) => (String(value || '').match(/[\p{L}\p{N}'’-]+/gu) || []).length;

function nodeText(node, max = 300, { images = true } = {}) {
  const parts = [];
  const visit = (current, depth) => {
    if (!current || depth > MAX_DEPTH) return;
    if (current.type === 'text') parts.push(current.data);
    if (current.type === 'tag' && SKIPPED_TAGS.has(current.name)) return;
    if (images && current.name === 'img') parts.push(attribute(current, 'alt'));
    for (const child of current.children || []) visit(child, depth + 1);
  };
  visit(node, 0);
  return clean(parts.join(' '), max);
}

// Image descriptions only count as the label when there are no words beside them:
// "icon Home" is a link called "Home".
const labelOf = (node) => nodeText(node, 240, { images: false })
  || nodeText(node, 240).replace(/^(?:icon|logo|image)$/i, '')
  || clean(attribute(node, 'aria-label') || attribute(node, 'title'), 240)
  || clean((node.children || []).map((child) => attribute(child, 'title') || attribute(child, 'aria-label')).join(' '), 240);

function ownsImage(node) {
  return (node.children || []).some((child) => ['img', 'svg', 'picture'].includes(child.name) || ownsImage(child));
}

// Panels that a visible control opens (accordions, tabs, "details") are content
// a patient can reach. Anything else marked hidden is not.
function revealedIds($) {
  const ids = new Set();
  $('[aria-controls],[data-target],[data-bs-target]').each((_, element) => {
    for (const name of ['aria-controls', 'data-target', 'data-bs-target']) {
      const value = attribute(element, name).replace(/^#/, '');
      if (value) ids.add(value);
    }
  });
  return ids;
}

function isHidden(node, revealed) {
  const marked = 'hidden' in (node.attribs || {})
    || attribute(node, 'aria-hidden') === 'true'
    || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attribute(node, 'style'));
  if (!marked) return false;
  return !(attribute(node, 'role') === 'tabpanel' || revealed.has(attribute(node, 'id')));
}

/** Top-level items of a menu, with the items nested beneath them. */
function menuItems($, nav, baseUrl) {
  const items = [];
  const push = (node, depth) => {
    const anchor = node.name === 'a' ? node : $(node).find('a[href]').first().get(0);
    const ownAnchor = $(node).children('a,button,span,div').first().get(0) || anchor;
    const label = clean(labelOf(ownAnchor || node) || labelOf(anchor || node), 120);
    const url = anchor ? normalizeDiscoveredUrl(attribute(anchor, 'href'), baseUrl, { forCrawl: false }) : null;
    if (label) items.push({ label, url: url?.toString() || null, depth });
  };
  const lists = $(nav).find('ul,ol').toArray().filter((list) => !$(list).parentsUntil(nav).is('ul,ol'));
  const largest = lists.sort((left, right) => $(right).children('li').length - $(left).children('li').length)[0];
  if (largest && $(largest).children('li').length >= 2) {
    $(largest).children('li').each((_, item) => {
      push(item, 1);
      $(item).find('li').slice(0, 60).each((__, nested) => push(nested, 2));
    });
  } else {
    $(nav).find('a[href]').slice(0, 60).each((_, anchor) => push(anchor, 1));
  }
  return items.slice(0, 250);
}

function readMenus($, baseUrl) {
  const semantic = menusWithin($, $('nav,[role="navigation"]').toArray(), baseUrl);
  if (semantic.length) return semantic;
  // Older templates mark their menu only with a class, or not at all.
  const classed = menusWithin($, $('ul,div').toArray().filter((node) => (
    hasToken(node, MENU_TOKEN) && !hasToken(node, NOT_A_MENU) && $(node).find('a[href]').length >= 4
  )), baseUrl);
  return classed.length ? classed : menusWithin($, $('header ul,[role="banner"] ul,#header ul,.header ul').toArray(), baseUrl);
}

function menusWithin($, roots, baseUrl) {
  const outer = roots.filter((node) => !roots.some((other) => other !== node && $(node).parents().is(other)));
  const menus = outer
    .filter((node) => !$(node).closest('main,[role="main"],footer,[role="contentinfo"],article,aside').length)
    .filter((node) => !MINOR_NAV.test(`${tokensOf(node).join(' ')} ${attribute(node, 'aria-label')}`))
    .map((node) => ({ label: clean(attribute(node, 'aria-label'), 80), items: menuItems($, node, baseUrl) }))
    .filter((menu) => menu.items.filter((item) => item.depth === 1).length >= 2);
  // Templates often print one menu twice, for wide and narrow screens.
  const distinct = [];
  for (const menu of menus) {
    const labels = new Set(menu.items.map((item) => item.label.toLowerCase()));
    const duplicate = distinct.find((other) => {
      const shared = other.items.filter((item) => labels.has(item.label.toLowerCase())).length;
      return shared / Math.min(labels.size, other.items.length) >= 0.6;
    });
    if (!duplicate) distinct.push(menu);
    else if (menu.items.length > duplicate.items.length) Object.assign(duplicate, menu);
  }
  return distinct;
}

/** The menu that carries the patient tasks; utility bars are passed over. */
export function mainMenu(menus) {
  const taskScore = (menu) => menu.items.filter((item) => linkTopics(item.label).length).length;
  return [...(menus || [])].sort((left, right) => (
    taskScore(right) - taskScore(left) || right.items.length - left.items.length
  ))[0] || null;
}

function readSearch($) {
  const fields = $('input').toArray().filter((input) => {
    const type = attribute(input, 'type').toLowerCase();
    if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'image'].includes(type)) return false;
    return type === 'search'
      || /^(?:s|q|search|query|keywords?|search[-_]?(?:term|query|field|text|input|box)|search_api_fulltext)$/i.test(attribute(input, 'name'))
      || /\bsearch\b/i.test(`${attribute(input, 'placeholder')} ${attribute(input, 'aria-label')} ${attribute(input, 'id')}`);
  });
  const embedded = $('.gcse-search,.gcse-searchbox,.gcse-searchbox-only,gcse\\:search').length > 0;
  if (!fields.length && !embedded) return { present: false, open: false };
  const collapsed = (node) => $(node).add($(node).parents()).toArray().some((element) => (
    element.name !== 'body' && element.name !== 'html' && (
      'hidden' in element.attribs || attribute(element, 'aria-hidden') === 'true' || hasToken(element, COLLAPSED_TOKEN)
    )
  ));
  return { present: true, open: embedded || fields.some((field) => !collapsed(field)) };
}

function readDesign($, html) {
  const components = new Set();
  $('[class*="nhsuk-"]').each((_, element) => {
    for (const token of attribute(element, 'class').split(/\s+/)) {
      const match = NHS_COMPONENT.exec(token);
      if (match) components.add(match[1]);
    }
  });
  const top = $('header,[role="banner"],#header,.header,.site-header').first();
  const scope = top.length ? top : $('body');
  const nhsLogo = scope.find('img,svg,a,span,div').slice(0, 250).toArray().some((element) => {
    const described = `${attribute(element, 'alt')} ${attribute(element, 'aria-label')}`;
    const source = `${attribute(element, 'src')} ${attribute(element, 'class')} ${attribute(element, 'id')}`;
    if (['img', 'svg'].includes(element.name) && /\bnhs\b/i.test(described)) return true;
    return /(?:^|[\s/_-])nhs(?:uk)?(?:[_-][a-z]+)*[_-]?logo|logo[_-]?nhs/i.test(source);
  });
  const styles = `${$('style').text()} ${$('[style]').slice(0, 300).map((_, element) => attribute(element, 'style')).get().join(' ')} ${attribute($('meta[name="theme-color"]').get(0), 'content')}`;
  return {
    components: [...components].sort(),
    nhsLogo,
    nhsColours: components.size > 0 || NHS_BLUE.test(styles) || NHS_STYLESHEET.test(html),
  };
}

function readMenuButton($) {
  const buttons = $('button,[role="button"],a,label').toArray().filter((element) => (
    /\b(?:menu|navigation|nav)\b/i.test(`${attribute(element, 'aria-label')} ${tokensOf(element).join(' ').replace(/[-_]/g, ' ')} ${attribute(element, 'aria-controls')}`)
    || /^(?:☰\s*)?(?:open |show |main )?menu$/i.test(nodeText(element, 40))
  ));
  if (!buttons.length) return { present: false, worded: false };
  return { present: true, worded: buttons.some((button) => /\bmenu\b/i.test(nodeText(button, 60))) };
}

/**
 * @returns the page's links (with region, position and topics), headed sections,
 * text blocks, menus, search box, overlay tools and NHS design signals.
 */
export function readPageStructure($, url, html) {
  const revealed = revealedIds($);
  const semanticHeader = $('header,[role="banner"]').length > 0;
  const semanticFooter = $('footer,[role="contentinfo"]').length > 0;
  const semanticNav = $('nav,[role="navigation"]').length > 0;
  const links = [];
  const sections = [{ level: 0, heading: '', kind: 'intro', region: 'main', text: '', links: [] }];
  const blocks = [];
  let offset = 0;
  let buffer = [];
  let boldCharacters = 0;
  let bufferContext = null;
  let mainLinkIndex = 0;

  const currentSection = () => sections.at(-1);
  const openSection = (section) => {
    if (sections.length < MAX_SECTIONS) sections.push({ text: '', links: [], ...section });
  };

  const flush = () => {
    const text = clean(buffer.join(' '), MAX_BLOCK_CHARS);
    const context = bufferContext;
    const bold = boldCharacters;
    buffer = [];
    boldCharacters = 0;
    bufferContext = null;
    if (!text || !context || context.hidden) return;
    const words = wordCount(text);
    if (context.region === 'main' && context.tag !== 'button' && words <= 12 && words >= 1
      && bold >= text.replace(/\s/g, '').length * 0.9 && !/[.!?]$/.test(text)) {
      openSection({ level: 7, heading: text, kind: 'bold', region: 'main' });
      return;
    }
    if (blocks.length < MAX_BLOCKS) blocks.push({ text, words, region: context.region, tag: context.tag });
    const section = currentSection();
    if (context.region === 'main') section.text = `${section.text}\n${text}`.slice(0, 12_000);
  };

  const regionFor = (node, context) => {
    const role = attribute(node, 'role').toLowerCase();
    // A cookie notice is not part of the practice's own writing.
    if (!['body', 'main', 'article'].includes(node.name) && hasToken(node, COOKIE_TOKEN)) return 'aside-locked';
    if (node.name === 'main' || role === 'main') return 'main-locked';
    if (context.locked) return context.region;
    if (node.name === 'footer' || role === 'contentinfo' || (!semanticFooter && hasToken(node, FOOTER_TOKEN))) return 'footer-locked';
    if (node.name === 'nav' || role === 'navigation' || (!semanticNav && hasToken(node, NAV_TOKEN))) return 'nav';
    if (context.region !== 'nav' && (node.name === 'header' || role === 'banner' || (!semanticHeader && hasToken(node, HEADER_TOKEN)))) {
      // A <header> that wraps the page's own h1 is a content header.
      return node.name === 'header' && $(node).closest('article,section').length ? context.region : 'header';
    }
    if (node.name === 'aside' || role === 'complementary') return 'aside';
    return context.region;
  };

  const visit = (node, context, depth) => {
    if (!node || depth > MAX_DEPTH) return;
    if (node.type === 'text') {
      if (!node.data.trim()) return;
      bufferContext ||= context;
      buffer.push(node.data);
      const characters = node.data.replace(/\s+/g, '').length;
      if (context.bold) boldCharacters += characters;
      if (!context.hidden && context.region !== 'nav') offset += characters;
      return;
    }
    if (node.type !== 'tag' && node.type !== 'root') return;
    const { name } = node;
    if (SKIPPED_TAGS.has(name)) return;
    if (name === 'br') {
      buffer.push(' ');
      return;
    }
    if (name === 'img') {
      if (!context.hidden && context.region !== 'nav') offset += IMAGE_SPACE;
      return;
    }

    const region = regionFor(node, context);
    const next = {
      region: region.replace('-locked', ''),
      locked: context.locked || region.endsWith('-locked'),
      hidden: context.hidden || (node.type === 'tag' && isHidden(node, revealed)),
      bold: context.bold || BOLD_TAGS.has(name),
      tag: BLOCK_TAGS.has(name) ? name : context.tag,
      insideLink: context.insideLink,
    };

    if (HEADING_TAG.test(name)) {
      flush();
      const heading = nodeText(node, 300);
      if (heading && !next.hidden) {
        openSection({ level: Number(name.slice(1)), heading, kind: 'heading', region: next.region });
      }
      offset += heading.length;
      // A heading can itself be a link, for example a card on the homepage.
      collectLinks(node, next);
      return;
    }
    const isAccordion = next.region === 'main' && !context.insideLink && (
      name === 'summary'
      || (name === 'button' && 'aria-expanded' in node.attribs)
      || (!$(node).find('h1,h2,h3,h4,h5,h6').length && hasToken(node, ACCORDION_TOKEN))
    );
    if (isAccordion) {
      flush();
      const heading = nodeText(node, 300);
      if (heading && !next.hidden && !/^(?:menu|search|close|open|more)$/i.test(heading)) {
        openSection({ level: 6, heading, kind: 'accordion', region: 'main' });
        offset += heading.length;
        return;
      }
    }

    if (name === 'a' && 'href' in node.attribs) {
      addLink(node, next);
      for (const child of node.children || []) visit(child, { ...next, insideLink: true }, depth + 1);
      return;
    }

    const block = BLOCK_TAGS.has(name);
    if (block) flush();
    if (CELL_TAGS.has(name)) buffer.push(' ');
    for (const child of node.children || []) visit(child, next, depth + 1);
    if (block) flush();
  };

  function addLink(node, context) {
    if (links.length >= MAX_LINKS || attribute(node, 'href').trim().startsWith('#')) return;
    const discovered = normalizeDiscoveredUrl(attribute(node, 'href'), url, { forCrawl: false });
    // Cloudflare swaps email addresses for links under /cdn-cgi/ that only work
    // once its script has run.
    if (!discovered || discovered.pathname.startsWith('/cdn-cgi/')) return;
    const label = labelOf(node);
    const supplier = onlineConsultationSupplier(discovered);
    const topics = linkTopics(label, discovered.pathname);
    if (supplier && !topics.includes('online_consultation')) topics.push('online_consultation');
    const inMain = context.region === 'main' && !context.hidden;
    const link = {
      url: discovered.toString(),
      crawlable: Boolean(normalizeDiscoveredUrl(discovered.toString(), url, { forCrawl: true })),
      label,
      sameSite: isSameWebsite(url, discovered),
      topics,
      kind: primaryTopic(topics),
      region: context.region,
      hidden: context.hidden,
      image: ownsImage(node),
      supplier,
      document: /\.(?:pdf|docx?|xlsx?|pptx?|odt|rtf)$/i.test(discovered.pathname),
      offset,
      mainIndex: inMain ? mainLinkIndex : null,
    };
    if (inMain) mainLinkIndex += 1;
    links.push(link);
    if (inMain && currentSection().links.length < 60) currentSection().links.push(links.length - 1);
  }

  function collectLinks(node, context) {
    for (const child of node.children || []) {
      if (child.name === 'a' && 'href' in child.attribs) addLink(child, context);
      else collectLinks(child, context);
    }
  }

  const body = $('body').get(0) || $.root().get(0);
  visit(body, { region: 'main', locked: false, hidden: false, bold: false, tag: 'body', insideLink: false }, 0);
  flush();

  const total = Math.max(1, offset);
  for (const link of links) {
    link.position = Math.round((link.offset / total) * 1000) / 1000;
    delete link.offset;
  }

  const homeLink = links.find((link) => (
    link.sameSite && ['header', 'nav', 'main'].includes(link.region) && links.indexOf(link) < 20
    && /^\/(?:(?:index|home|default)(?:\.\w+)?\/?)?$/i.test(new URL(link.url).pathname)
    && !/^(?:home(?: ?page)?|skip\b.*)$/i.test(link.label)
    && (link.image || /\b(?:surgery|practice|medical|health|centre|clinic|doctors|group|partnership)\b/i.test(link.label))
  ));

  return {
    links,
    sections: sections.filter((section) => section.region === 'main' && (section.heading || section.text)),
    blocks,
    menus: readMenus($, url),
    menuButton: readMenuButton($),
    search: readSearch($),
    overlays: {
      cookies: firstTool(COOKIE_TOOLS, html),
      popup: firstTool(POPUP_TOOLS, html) || ($('dialog[open],[role="dialog"]:not([hidden]):not([aria-hidden="true"])').toArray()
        .some((element) => !/cookie|menu|navigation|search/i.test(`${tokensOf(element).join(' ')} ${attribute(element, 'aria-label')} ${nodeText(element, 200)}`)
          && !/display\s*:\s*none/i.test(attribute(element, 'style')) && !hasToken(element, /^(?:fade|modal|hidden|is-hidden)$/i)) ? 'a dialog box' : null),
      widget: firstTool(WIDGET_TOOLS, html),
    },
    design: readDesign($, html),
    logoLinksHome: Boolean(homeLink),
    telephoneLinks: $('a[href^="tel:"]').length,
  };
}

// The most specific thing a link is for: "Contact us online" is an online form
// before it is a contact page.
const SPECIFIC_FIRST = ['online_consultation', 'cancel_appointment', 'urgent', 'fit_notes', 'proxy', 'named_gp', 'nhs_number'];
export function primaryTopic(topics) {
  return SPECIFIC_FIRST.find((id) => topics.includes(id)) || topics[0] || 'other';
}
