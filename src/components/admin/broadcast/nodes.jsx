/* eslint-disable react-refresh/only-export-components -- editor extensions, not components */
import { useContext } from 'react';
import { Extension, Node } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { Link } from '@tiptap/extension-link';
import { TextAlign } from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { ImageOff, LoaderCircle } from 'lucide-react';
import { BOX_TONES, BUTTON_TONES, PICTURE_SIZES, TEXT_COLORS } from '../../../../api/_lib/broadcastEmail.js';
import { StudioContext } from './StudioContext.js';

/**
 * A block whose settings are plain JSON. Copying one inside the editor carries
 * the settings along; nothing pasted from elsewhere can create one.
 */
const settingsBlock = ({ name, defaults, View, ...options }) => Node.create({
  name,
  group: 'block',
  draggable: true,
  ...options,
  addAttributes: () => Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, { default: value, rendered: false }])),
  parseHTML: () => [{
    tag: `div[data-caip-${name.toLowerCase()}]`,
    getAttrs: (element) => {
      try {
        return JSON.parse(element.getAttribute(`data-caip-${name.toLowerCase()}`));
      } catch {
        return false;
      }
    },
  }],
  renderHTML: ({ node }) => ['div', { [`data-caip-${name.toLowerCase()}`]: JSON.stringify(node.attrs) }, ...(options.content ? [0] : [])],
  addNodeView: () => ReactNodeViewRenderer(View),
});

const PICTURE = { src: '', alt: '', href: '', frame: false, naturalWidth: null, naturalHeight: null, uploadId: null };

function Picture({ attrs, width }) {
  const { uploads } = useContext(StudioContext);
  if (!attrs.src) {
    const loading = uploads.has(attrs.uploadId);
    return (
      <span className="em-picture-empty" role="status">
        {loading ? <LoaderCircle size={20} className="animate-spin" /> : <ImageOff size={20} />}
        {loading ? 'Adding your picture…' : 'This picture didn’t load. Choose it again or remove it.'}
      </span>
    );
  }
  return (
    <img
      src={attrs.src}
      alt={attrs.alt}
      draggable={false}
      className={attrs.frame ? 'em-framed' : undefined}
      style={{ width: Math.min(width, attrs.naturalWidth || width) }}
    />
  );
}

const PictureNotes = ({ attrs }) => (attrs.src && !attrs.alt ? <span className="em-note">Needs a description</span> : null);

function PictureView({ node }) {
  const { attrs } = node;
  return (
    <NodeViewWrapper className="em-block em-picture" style={{ textAlign: attrs.align }} data-drag-handle>
      <Picture attrs={attrs} width={PICTURE_SIZES[attrs.size] || PICTURE_SIZES.full} />
      {attrs.caption && <span className="em-caption">{attrs.caption}</span>}
      <PictureNotes attrs={attrs} />
    </NodeViewWrapper>
  );
}

function PictureTextView({ node }) {
  return (
    <NodeViewWrapper className="em-block em-side" data-side={node.attrs.side}>
      <div className="em-side-picture" contentEditable={false} data-drag-handle>
        <Picture attrs={node.attrs} width={196} />
        <PictureNotes attrs={node.attrs} />
      </div>
      <NodeViewContent className="em-side-text" />
    </NodeViewWrapper>
  );
}

function ButtonView({ node }) {
  const tone = BUTTON_TONES[node.attrs.tone] || BUTTON_TONES.blue;
  return (
    <NodeViewWrapper className="em-block em-button" style={{ textAlign: node.attrs.align }} data-drag-handle>
      <span style={{ background: tone.background, color: tone.text, borderColor: tone.border }}>{node.attrs.label || 'Button'} &nbsp;→</span>
      {!node.attrs.href && <span className="em-note">Needs a link</span>}
    </NodeViewWrapper>
  );
}

function BoxView({ node }) {
  const tone = BOX_TONES[node.attrs.tone] || BOX_TONES.blue;
  return (
    <NodeViewWrapper className="em-box" style={{ background: tone.background, borderLeftColor: tone.border }}>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

function NewsView({ node }) {
  const { news } = useContext(StudioContext);
  const item = news.get(node.attrs.newsId);
  return (
    <NodeViewWrapper className="em-block em-news" data-drag-handle>
      {item
        ? <><strong>{item.headline}</strong>{String(item.body || '').split(/\n\n+/).map((part, index) => <p key={index}>{part}</p>)}</>
        : <strong>This news item has been deleted. Remove it before you send.</strong>}
    </NodeViewWrapper>
  );
}

/** Text colours the email allows. Colours pasted from Word are dropped, not shown and then lost. */
const TextColor = Extension.create({
  name: 'emailTextColor',
  addGlobalAttributes: () => [{
    types: ['textStyle'],
    attributes: {
      color: {
        default: null,
        parseHTML: (element) => {
          const channels = element.style.color.match(/\d+/g);
          const hex = channels?.length === 3 ? `#${channels.map((value) => Number(value).toString(16).padStart(2, '0')).join('')}` : element.style.color;
          return Object.values(TEXT_COLORS).includes(hex) ? hex : null;
        },
        renderHTML: ({ color }) => (color ? { style: `color:${color}` } : {}),
      },
    },
  }],
});

const pictureFiles = (data) => [...(data?.files || [])].filter((file) => file.type.startsWith('image/'));

/** Pictures pasted or dropped onto the page. `onFiles` gets the position they were dropped at. */
export const PictureFiles = Extension.create({
  name: 'pictureFiles',
  addOptions: () => ({ onFiles: () => {} }),
  addProseMirrorPlugins() {
    const { editor, options } = this;
    return [new Plugin({
      props: {
        handlePaste(_view, event) {
          const files = pictureFiles(event.clipboardData);
          // Text copied from Word or Excel also comes with a picture of itself. The text is what's wanted.
          if (!files.length || event.clipboardData.getData('text/plain').trim()) return false;
          options.onFiles(editor, files);
          return true;
        },
        handleDrop(view, event, _slice, moved) {
          const files = moved ? [] : pictureFiles(event.dataTransfer);
          if (!files.length) return false;
          event.preventDefault();
          const point = view.posAtCoords({ left: event.clientX, top: event.clientY });
          options.onFiles(editor, files, point?.pos);
          return true;
        },
      },
    })];
  },
});

export const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    strike: false,
    link: false,
    dropcursor: { color: '#0065f8', width: 3 },
  }),
  // Words typed after a link aren't part of it.
  Link.extend({ inclusive: false }).configure({ openOnClick: false, defaultProtocol: 'https' }),
  TextStyle,
  TextColor,
  TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right'] }),
  Placeholder.configure({ placeholder: ({ editor, node }) => (node.type.name === 'heading' ? 'Heading' : editor.isEmpty ? 'Write your email, or paste a picture straight in…' : '') }),
  settingsBlock({ name: 'picture', atom: true, defaults: { ...PICTURE, caption: '', size: 'full', align: 'center' }, View: PictureView }),
  settingsBlock({ name: 'pictureText', content: '(paragraph | heading | bulletList | orderedList | emailButton)+', isolating: true, defaults: { ...PICTURE, side: 'left' }, View: PictureTextView }),
  settingsBlock({ name: 'emailButton', atom: true, defaults: { label: '', href: '', tone: 'blue', align: 'left' }, View: ButtonView }),
  settingsBlock({ name: 'box', content: '(paragraph | heading | bulletList | orderedList | emailButton)+', draggable: false, defaults: { tone: 'blue' }, View: BoxView }),
  settingsBlock({ name: 'newsItem', atom: true, defaults: { newsId: '' }, View: NewsView }),
];
