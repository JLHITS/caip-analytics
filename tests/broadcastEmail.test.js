import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcastEmail, emailProblems, linkUrl, newsIdsIn, pictureUrl, readEmail, subjectFor } from '../api/_lib/broadcastEmail.js';

const APP = 'https://caip.app';
const words = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const picture = (attrs) => ({ type: 'picture', attrs: { src: '/email/qof-compass.png', alt: 'QOF Compass', naturalWidth: 1200, size: 'full', ...attrs } });
const write = (content, rest = {}) => readEmail({ label: 'update', heading: 'QOF Compass is live', doc: { type: 'doc', content }, ...rest });
const build = (email, extra = {}) => broadcastEmail({ email, appUrl: APP, to: 'gp@nhs.net', unsubscribeToken: 'tok', ...extra });
const errors = (email, options) => emailProblems(email, options).filter((problem) => problem.level === 'error').map((problem) => problem.text);

test('a linked picture is sent with its address, description and link', () => {
  const { html, text } = build(write([picture({ href: 'caip.app/qof-compass', caption: 'Your quick wins' })]));
  const [link] = html.match(/<a href="https:\/\/caip\.app\/qof-compass"[^>]*><img [^>]+><\/a>/);
  assert.match(link, /src="https:\/\/caip\.app\/email\/qof-compass\.png"/);
  assert.match(link, /alt="QOF Compass"/);
  assert.match(link, /width="534"/, 'Outlook sizes a picture from its width attribute');
  assert.match(html, /Your quick wins/);
  assert.match(text, /\[Picture: QOF Compass\]\nYour quick wins\nhttps:\/\/caip\.app\/qof-compass/);
});

test('a picture is never stretched past its real size', () => {
  assert.match(build(write([picture({ naturalWidth: 120 })])).html, /width="120" alt="QOF Compass"/);
  assert.match(build(write([picture({ size: 'small' })])).html, /width="200" alt="QOF Compass"/);
});

test('text styles, links, lists and boxes reach the email', () => {
  const { html, text } = build(write([
    { type: 'heading', attrs: { level: 2, textAlign: 'center' }, content: [words('What it does')] },
    p(words('Bold', { type: 'bold' }), words(' and '), words('linked', { type: 'link', attrs: { href: '/guides/qof-compass' } }), words(' green', { type: 'textStyle', attrs: { color: '#007F3B' } })),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(words('One')), { type: 'orderedList', content: [{ type: 'listItem', content: [p(words('Inner'))] }] }] }] },
    { type: 'box', attrs: { tone: 'green' }, content: [p(words('Free to use'))] },
    { type: 'emailButton', attrs: { label: 'Open QOF Compass', href: '/qof-compass', tone: 'green', align: 'center' } },
  ]));
  assert.match(html, /<h2 [^>]*text-align:center;">What it does<\/h2>/);
  assert.match(html, /<strong>Bold<\/strong> and <a href="https:\/\/caip\.app\/guides\/qof-compass"[^>]*>linked<\/a><span style="color:#007f3b;"> green<\/span>/);
  assert.match(html, /<ul [^>]+><li [^>]+>One<ol /);
  assert.match(html, /background:#ecfdf5[^>]+><tr><td [^>]+><p [^>]+>Free to use<\/p>/);
  assert.match(html, /<td align="center"[^>]*>\n<table[^>]*><tr><td align="center" bgcolor="#007f3b"/);
  assert.match(text, /linked \(https:\/\/caip\.app\/guides\/qof-compass\)/);
  assert.match(text, /- One\n {2}1\. Inner/);
  assert.match(text, /Open QOF Compass: https:\/\/caip\.app\/qof-compass/);
});

test('nothing an administrator pastes can add markup or a script link', () => {
  const { html, subject } = build(write([
    p(words('<script>alert(1)</script>'), words('bad', { type: 'link', attrs: { href: 'javascript:alert(1)' } }), words('red', { type: 'textStyle', attrs: { color: 'red;background:url(x)' } })),
    picture({ src: 'javascript:alert(1)' }), picture({ alt: '"><img src=x onerror=alert(1)>' }),
    { type: 'emailButton', attrs: { label: '<b>Go</b>', href: 'https://caip.app/?a="><script>' } },
    { type: 'rawHtml', attrs: { html: '<iframe></iframe>' } },
  ], { heading: 'A & B <i>', subject: 'Hello\r\nBcc: all@nhs.net' }));
  assert.doesNotMatch(html, /<script|<iframe|javascript:|<img src=x|background:url\(x|<b>Go/);
  assert.match(html, /A &amp; B &lt;i&gt;<\/h1>/);
  assert.equal(subject, 'Hello Bcc: all@nhs.net');
});

test('link boxes accept what people type and refuse what isn’t a link', () => {
  assert.equal(linkUrl('caip.app/qof-compass'), 'https://caip.app/qof-compass');
  assert.equal(linkUrl('/qof-compass', APP), 'https://caip.app/qof-compass');
  assert.equal(linkUrl('hello@caip.app'), 'mailto:hello@caip.app');
  for (const bad of ['', 'click here', 'qof', '//evil.example', 'javascript:alert(1)', 'data:text/html,x', 'https://']) assert.equal(linkUrl(bad), '', bad);
  assert.equal(pictureUrl(`/api/email-image?id=${'a'.repeat(32)}`, APP), `https://caip.app/api/email-image?id=${'a'.repeat(32)}`);
  for (const bad of ['blob:https://caip.app/1', 'data:image/png;base64,AA', 'http://example.com/a.png', '/api/email-image?id=1', '/email/../admin.png']) assert.equal(pictureUrl(bad), '', bad);
});

test('the picture beside text stacks on phones and holds its columns in Outlook', () => {
  const { html } = build(write([{ type: 'pictureText', attrs: { ...picture().attrs, side: 'right' }, content: [p(words('Beside it'))] }]));
  assert.ok(html.indexOf('Beside it') < html.indexOf('/email/qof-compass.png'));
  assert.equal(html.match(/<!--\[if mso\]>/g).length, 4, 'three column markers and the one in the page head');
  assert.match(html, /max-width:320px/);
});

test('news items use the published wording, and a deleted one stops the email', () => {
  const email = write([{ type: 'newsItem', attrs: { newsId: 'n1' } }], { label: 'news', heading: 'What’s new' });
  const news = new Map([['n1', { id: 'n1', headline: 'Workforce & more', body: 'First\n\nSecond' }]]);
  assert.deepEqual(newsIdsIn(email.doc), ['n1']);
  assert.match(build(email, { news }).html, /Workforce &amp; more[\s\S]+First<br><br>Second/);
  assert.deepEqual(errors(email, { news }), []);
  assert.deepEqual(errors(email, { news: new Map() }), ['A news item in this email has been deleted. Remove it.']);
  assert.equal(subjectFor(email), 'What’s new');
});

test('the checks name what would go wrong', () => {
  assert.deepEqual(errors(write([p()], { heading: '' })), ['Add a headline.', 'Write something in the email.']);
  assert.deepEqual(errors(write([picture({ src: 'blob:x' })])), ['One picture hasn’t loaded. Choose it again or remove it.']);
  assert.deepEqual(errors(write([p(words('Hi')), { type: 'emailButton', attrs: { label: '', href: 'nope' } }])), ['A button has no words on it.', 'A button has no link, or its link isn’t a web address.']);
  assert.match(emailProblems(write([picture({ alt: '' })]))[0].text, /One picture has no description/);
  assert.deepEqual(emailProblems(write([picture()])), []);
});

test('the footer keeps each subscriber’s own unsubscribe link', () => {
  const { html, text } = build(write([p(words('Hi'))]), { to: 'a+b@nhs.net' });
  assert.match(html, /\?unsubscribe=tok&email=a%2Bb%40nhs\.net/);
  assert.match(text, /Unsubscribe: https:\/\/caip\.app\/\?unsubscribe=tok/);
});

test('an oversized email is refused', () => {
  assert.throws(() => write([p(words('x'.repeat(200_001)))]), /too long/);
});
