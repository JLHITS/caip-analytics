// Ready-made pictures and starting points. The pictures live in /public/email,
// so their addresses never change and emails already sent keep working.
export const CAIP_LINKS = [
  { href: 'https://caip.app', label: 'CAIP home page' },
  { href: 'https://caip.app/qof-compass', label: 'QOF Compass' },
  { href: 'https://caip.app/guides/qof-compass', label: 'QOF Compass video guide' },
  { href: 'https://caip.app/national', label: 'Demand & Capacity' },
  { href: 'https://caip.app/guides/demand-and-capacity', label: 'Demand & Capacity video guide' },
  { href: 'https://caip.app/practice-website-inspector', label: 'Practice Website Inspector' },
];

// Every figure in the QOF Compass pictures belongs to a made-up practice.
export const CAIP_PICTURES = [
  { id: 'qof-quick-wins', name: 'QOF Compass: quick wins', src: '/email/qof-quick-wins.png', width: 1168, height: 1276, href: 'https://caip.app/qof-compass', alt: 'QOF Compass listing a practice’s quick wins, with how many patients each needs and what it’s worth' },
  { id: 'qof-worth', name: 'QOF Compass: what it’s worth', src: '/email/qof-worth.jpg', width: 1156, height: 420, href: 'https://caip.app/qof-compass', alt: 'QOF Compass showing the points earned so far and the money still available' },
  { id: 'qof-video-guide', name: 'QOF Compass video guide', src: '/email/qof-video-guide.jpg', width: 1200, height: 675, href: 'https://caip.app/guides/qof-compass', alt: 'Watch the QOF Compass video guide, 6 minutes 32 seconds' },
  { id: 'systmone-qof-button', name: 'SystmOne: Print QOF Summary Sheets', src: '/email/systmone-qof-button.png', width: 1128, height: 438, href: '', alt: 'The Print QOF Summary Sheets button, at the top left of SystmOne’s QOF Indicators screen' },
  { id: 'demand-and-capacity', name: 'Demand & Capacity', src: '/email/demand-and-capacity.jpg', width: 1200, height: 430, href: 'https://caip.app/national', alt: 'Demand & Capacity: compare your practice or PCN with peers across England' },
  { id: 'website-inspector', name: 'Practice Website Inspector', src: '/email/website-inspector.png', width: 1200, height: 695, href: 'https://caip.app/practice-website-inspector', alt: 'Practice Website Inspector: check a practice website against NHS England’s 50 usability standards' },
  { id: 'caip-tools', name: 'All practice tools', src: '/email/caip-tools.png', width: 1200, height: 675, href: 'https://caip.app', alt: 'CAIP’s practice tools, including QOF Compass, Practice Website Inspector and Triage Analysis' },
];

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const link = (value, href) => ({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href } }] });
const p = (...content) => ({ type: 'paragraph', content: content.map((item) => (typeof item === 'string' ? text(item) : item)) });
const bullets = (...items) => ({ type: 'bulletList', content: items.map((item) => ({ type: 'listItem', content: [p(...item)] })) });
const doc = (...content) => ({ type: 'doc', content });

export const blankEmail = () => ({ label: 'update', heading: '', subject: '', previewText: '', doc: doc({ type: 'paragraph' }) });

export const pictureAttrs = ({ src, alt = '', href = '', width, height, naturalWidth = width, naturalHeight = height }) => ({
  src, alt, href, naturalWidth, naturalHeight, uploadId: null,
});

const openCaip = { type: 'emailButton', attrs: { label: 'Open CAIP Analytics', href: 'https://caip.app', tone: 'blue', align: 'left' } };

/** One news item as an email of its own, in the words on the site. */
export const newsEmail = ({ headline, body }) => ({
  label: 'news',
  heading: headline,
  subject: '',
  previewText: '',
  doc: doc(
    ...body.split(/\n{2,}/).map((part) => ({
      type: 'paragraph',
      content: part.split('\n').flatMap((line, index) => [...(index ? [{ type: 'hardBreak' }] : []), ...(line ? [text(line)] : [])]),
    })),
    openCaip,
  ),
});

const caipPicture = (id) => ({ type: 'picture', attrs: { ...pictureAttrs(CAIP_PICTURES.find((picture) => picture.id === id)), size: 'full', align: 'center', caption: '', frame: true } });

export const STARTERS = [
  { id: 'blank', name: 'Blank email', about: 'Start from nothing.', build: blankEmail },
  {
    id: 'qof-compass',
    name: 'QOF Compass announcement',
    about: 'Pictures, links and wording ready to edit.',
    build: () => ({
      label: 'update',
      heading: 'Find your QOF quick wins with QOF Compass',
      subject: '',
      previewText: 'See where to focus before QOF is scored on 31 March.',
      doc: doc(
        p('QOF is scored on 31 March. ', text('QOF Compass', 'bold'), ' is a new free tool that helps your practice decide where to focus before then.'),
        caipPicture('qof-quick-wins'),
        p('Find your practice to see what QOF 2026/27 could be worth, based on your published results. Then add a QOF report from your clinical system to see:'),
        bullets(
          [text('Quick wins', 'bold'), ': a few patients away from full points'],
          [text('Falling behind', 'bold'), ': further back than you were at this stage last year'],
          [text('Biggest gaps', 'bold'), ': the most points and money still to earn'],
        ),
        { type: 'emailButton', attrs: { label: 'Open QOF Compass', href: 'https://caip.app/qof-compass', tone: 'blue', align: 'left' } },
        { type: 'heading', attrs: { level: 2 }, content: [text('Using SystmOne?')] },
        p('Open Reporting, then QOF Indicators, and press ', text('Print QOF Summary Sheets', 'bold'), '. Add both of the files it gives you.'),
        caipPicture('systmone-qof-button'),
        { type: 'heading', attrs: { level: 2 }, content: [text('New to QOF Compass?')] },
        p('The ', link('video guide', 'https://caip.app/guides/qof-compass'), ' walks through the whole tool.'),
        caipPicture('qof-video-guide'),
        { type: 'box', attrs: { tone: 'green' }, content: [
          p('Sign in with your NHS.net email. Your report is read in your browser, not uploaded. Please use reports with totals only, never patient lists. QOF Compass is a planning guide, not a payment statement.'),
        ] },
      ),
    }),
  },
  {
    id: 'news',
    name: 'News round-up',
    about: 'Every news item on the site, in order.',
    build: (newsItems) => ({
      label: 'news',
      heading: 'What’s new on CAIP.app',
      subject: '',
      previewText: '',
      doc: doc(
        p('Here’s what’s new since we last wrote.'),
        ...newsItems.filter((item) => item.active).slice(0, 20).map((item) => ({ type: 'newsItem', attrs: { newsId: item.id } })),
        openCaip,
      ),
    }),
  },
];
