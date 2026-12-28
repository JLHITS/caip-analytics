import { useState } from 'react';
import { useEditorState } from '@tiptap/react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Baseline, Bold, ImagePlus, Italic, Link2, List, ListOrdered, MessageSquareText,
  Minus, Newspaper, PanelLeft, RectangleHorizontal, Redo2, RemoveFormatting, Underline, Undo2,
} from 'lucide-react';
import { TEXT_COLORS, linkUrl } from '../../../../api/_lib/broadcastEmail.js';
import { edit, insertBlock, moveBlock } from './commands.js';
import { Field, INPUT, LinkField, PRIMARY, SECONDARY } from './ui.jsx';

const COLOR_NAMES = { blue: 'Blue', green: 'Green', red: 'Red', amber: 'Amber', grey: 'Grey' };

function Tool({ icon, label, active, ...props }) {
  const Icon = icon;
  return (
    <button
      type="button" title={label} aria-label={label} aria-pressed={active}
      // Keeps the words selected while a tool is pressed.
      onMouseDown={(event) => event.preventDefault()}
      className={`p-2 rounded-md transition-colors disabled:opacity-30 ${active ? 'bg-blue-100 text-blue-800' : 'text-slate-700 hover:bg-slate-100'}`}
      {...props}
    >
      <Icon size={17} />
    </button>
  );
}

const Gap = () => <span className="w-px h-6 mx-1 bg-slate-200" aria-hidden="true" />;

/** Adds a link to the selected words, or adds new linked words when nothing is selected. */
function LinkPanel({ editor, onClose }) {
  const [current] = useState(() => editor.getAttributes('link').href || '');
  const [href, setHref] = useState(current);
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const needsWords = editor.state.selection.empty && !current;
  const apply = (event) => {
    event.preventDefault();
    const url = linkUrl(href);
    if (!url) { setError('Enter a web address, such as caip.app/qof-compass.'); return; }
    if (needsWords) edit(editor).insertContent({ type: 'text', text: words.trim() || url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    else edit(editor).extendMarkRange('link').setLink({ href: url }).run();
    onClose();
  };
  return (
    <form onSubmit={apply} className="flex flex-wrap items-end gap-2 p-3 border-t border-slate-200 bg-slate-50">
      {needsWords && <div className="flex-1 min-w-40"><Field label="Words to show"><input autoFocus value={words} onChange={(event) => setWords(event.target.value)} className={INPUT} /></Field></div>}
      <div className="flex-[2] min-w-52"><LinkField label="Link to" value={href} onChange={(value) => { setHref(value); setError(''); }} autoFocus={!needsWords} /></div>
      <button type="submit" className={PRIMARY}>{current ? 'Change link' : 'Add link'}</button>
      {current && <button type="button" className={SECONDARY} onClick={() => { edit(editor).extendMarkRange('link').unsetLink().run(); onClose(); }}>Remove link</button>}
      <button type="button" className={SECONDARY} onClick={() => { editor.view.focus(); onClose(); }}>Cancel</button>
      {error && <p role="alert" className="w-full text-xs text-red-700">{error}</p>}
    </form>
  );
}

export default function Toolbar({ editor, onPicture, onNews }) {
  const [panel, setPanel] = useState(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      style: current.isActive('heading', { level: 2 }) ? '2' : current.isActive('heading', { level: 3 }) ? '3' : 'text',
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      link: current.isActive('link'),
      bullets: current.isActive('bulletList'),
      numbers: current.isActive('orderedList'),
      align: ['center', 'right'].find((side) => current.isActive({ textAlign: side })) || 'left',
      color: current.getAttributes('textStyle').color || null,
      undo: current.can().undo(),
      redo: current.can().redo(),
    }),
  });
  const run = (change) => change(edit(editor)).run();
  const toggle = (name) => setPanel((open) => (open === name ? null : name));
  const add = (json) => { setPanel(null); insertBlock(editor, json); };

  const blocks = [
    { label: 'Picture', icon: ImagePlus, onClick: () => onPicture('picture') },
    { label: 'Picture and text', icon: PanelLeft, onClick: () => onPicture('pictureText') },
    { label: 'Button', icon: RectangleHorizontal, onClick: () => add({ type: 'emailButton', attrs: { label: 'Open CAIP Analytics', href: 'https://caip.app' } }) },
    { label: 'Box', icon: MessageSquareText, onClick: () => add({ type: 'box', content: [{ type: 'paragraph' }] }) },
    { label: 'News item', icon: Newspaper, onClick: onNews },
    { label: 'Line', icon: Minus, onClick: () => add({ type: 'horizontalRule' }) },
  ];

  return (
    <div className="border-t border-slate-200">
      <div role="toolbar" aria-label="Text" className="em-tools flex flex-wrap items-center gap-0.5 px-2 py-1.5">
        <select
          aria-label="Text style" value={state.style}
          onChange={(event) => run((chain) => (event.target.value === 'text' ? chain.setParagraph() : chain.setHeading({ level: Number(event.target.value) })))}
          className="mr-1 py-1.5 pl-2 pr-7 text-sm text-slate-800 border border-slate-300 rounded-md bg-white"
        >
          <option value="text">Text</option>
          <option value="2">Heading</option>
          <option value="3">Small heading</option>
        </select>
        <Tool icon={Bold} label="Bold" active={state.bold} onClick={() => run((chain) => chain.toggleBold())} />
        <Tool icon={Italic} label="Italic" active={state.italic} onClick={() => run((chain) => chain.toggleItalic())} />
        <Tool icon={Underline} label="Underline" active={state.underline} onClick={() => run((chain) => chain.toggleUnderline())} />
        <Tool icon={Baseline} label="Text colour" active={Boolean(state.color)} aria-expanded={panel === 'color'} onClick={() => toggle('color')} />
        <Tool icon={Link2} label="Link" active={state.link} aria-expanded={panel === 'link'} onClick={() => toggle('link')} />
        <Gap />
        <Tool icon={List} label="Bullet list" active={state.bullets} onClick={() => run((chain) => chain.toggleBulletList())} />
        <Tool icon={ListOrdered} label="Numbered list" active={state.numbers} onClick={() => run((chain) => chain.toggleOrderedList())} />
        <Tool icon={AlignLeft} label="Align left" active={state.align === 'left'} onClick={() => run((chain) => chain.setTextAlign('left'))} />
        <Tool icon={AlignCenter} label="Centre" active={state.align === 'center'} onClick={() => run((chain) => chain.setTextAlign('center'))} />
        <Tool icon={AlignRight} label="Align right" active={state.align === 'right'} onClick={() => run((chain) => chain.setTextAlign('right'))} />
        <Tool icon={RemoveFormatting} label="Clear styling" onClick={() => run((chain) => chain.unsetAllMarks().setParagraph().unsetTextAlign())} />
        <Gap />
        <Tool icon={ArrowUp} label="Move up" onClick={() => moveBlock(editor, -1)} />
        <Tool icon={ArrowDown} label="Move down" onClick={() => moveBlock(editor, 1)} />
        <Tool icon={Undo2} label="Undo" disabled={!state.undo} onClick={() => run((chain) => chain.undo())} />
        <Tool icon={Redo2} label="Redo" disabled={!state.redo} onClick={() => run((chain) => chain.redo())} />
      </div>
      {panel === 'color' && (
        <div role="toolbar" aria-label="Text colour" className="flex flex-wrap items-center gap-1 px-3 py-2 border-t border-slate-200 bg-slate-50">
          {[[null, 'Standard'], ...Object.entries(TEXT_COLORS).map(([id, value]) => [value, COLOR_NAMES[id]])].map(([value, name]) => (
            <button
              key={name} type="button" aria-pressed={state.color === value}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { run((chain) => chain.setMark('textStyle', { color: value }).removeEmptyTextStyle()); setPanel(null); }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border ${state.color === value ? 'border-blue-500 bg-white' : 'border-transparent hover:bg-white'}`}
            >
              <span className="w-3.5 h-3.5 rounded-full" style={{ background: value || '#334155' }} />{name}
            </button>
          ))}
        </div>
      )}
      {panel === 'link' && <LinkPanel editor={editor} onClose={() => setPanel(null)} />}
      <div role="toolbar" aria-label="Add to the email" className="em-tools flex flex-wrap items-center gap-1 px-2 py-1.5 border-t border-slate-200">
        <span className="px-1.5 text-xs font-semibold text-slate-500">Add</span>
        {blocks.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.label} type="button" onMouseDown={(event) => event.preventDefault()} onClick={item.onClick} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 rounded-md hover:bg-blue-50 hover:text-blue-800">
              <Icon size={15} />{item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
