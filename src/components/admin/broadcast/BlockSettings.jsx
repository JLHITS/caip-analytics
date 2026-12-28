import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { linkUrl } from '../../../../api/_lib/broadcastEmail.js';
import { moveBlock, removeBlock, setBlockAttrs, togglePictureText } from './commands.js';
import { Choice, Field, INPUT, LinkField, SECONDARY } from './ui.jsx';

const TITLES = { picture: 'Picture', pictureText: 'Picture and text', emailButton: 'Button', box: 'Box', newsItem: 'News item' };
const SIDES = [{ id: 'left', label: 'Left' }, { id: 'center', label: 'Centre' }, { id: 'right', label: 'Right' }];
const badLink = (href) => (href && !linkUrl(href) ? 'That isn’t a web address yet.' : undefined);

/** Settings for whichever picture, button or box is being worked on. */
export default function BlockSettings({ editor, block, onReplace, onClose }) {
  const { type, attrs } = block;
  const set = (change) => setBlockAttrs(editor, block.pos, change);
  const isPicture = type === 'picture' || type === 'pictureText';
  return (
    <section aria-label={`${TITLES[type]} settings`} className="p-4 space-y-3 bg-white border-2 border-blue-500 rounded-xl max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:max-h-[46vh] max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:shadow-2xl">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">{TITLES[type]}</h3>
        <div className="flex">
          <button type="button" title="Move up" aria-label={`Move ${TITLES[type].toLowerCase()} up`} onClick={() => moveBlock(editor, -1)} className="p-1.5 rounded text-slate-600 hover:bg-slate-100"><ArrowUp size={16} /></button>
          <button type="button" title="Move down" aria-label={`Move ${TITLES[type].toLowerCase()} down`} onClick={() => moveBlock(editor, 1)} className="p-1.5 rounded text-slate-600 hover:bg-slate-100"><ArrowDown size={16} /></button>
          <button type="button" title="Remove" aria-label={`Remove ${TITLES[type].toLowerCase()}`} onClick={() => removeBlock(editor, block)} className="p-1.5 rounded text-red-600 hover:bg-red-50"><Trash2 size={16} /></button>
          <button type="button" aria-label="Close settings" onClick={onClose} className="p-1.5 rounded text-slate-600 hover:bg-slate-100 lg:hidden"><X size={16} /></button>
        </div>
      </div>

      {isPicture && (
        <>
          <LinkField label="Opens this link" hint={badLink(attrs.href)} value={attrs.href} onChange={(href) => set({ href })} />
          <Field label="Description" hint="Shown when an inbox hides pictures, and read out by screen readers.">
            <textarea rows={2} maxLength={300} value={attrs.alt} onChange={(event) => set({ alt: event.target.value })} placeholder="e.g. QOF Compass showing three quick wins" className={INPUT} />
          </Field>
          {type === 'picture' && (
            <>
              <Field label="Caption (optional)"><input maxLength={200} value={attrs.caption} onChange={(event) => set({ caption: event.target.value })} className={INPUT} /></Field>
              <Choice label="Size" value={attrs.size} onChange={(size) => set({ size })} options={[{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'full', label: 'Full width' }]} />
              <Choice label="Position" value={attrs.align} onChange={(align) => set({ align })} options={SIDES} />
            </>
          )}
          {type === 'pictureText' && <Choice label="Picture on the" value={attrs.side} onChange={(side) => set({ side })} options={[SIDES[0], SIDES[2]]} />}
          <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={attrs.frame} onChange={(event) => set({ frame: event.target.checked })} className="rounded border-slate-300" />Thin border</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECONDARY} onClick={onReplace}>Replace picture</button>
            <button type="button" className={SECONDARY} onClick={() => togglePictureText(editor, block)}>{type === 'picture' ? 'Put text beside it' : 'Move text below'}</button>
          </div>
        </>
      )}

      {type === 'emailButton' && (
        <>
          <Field label="Words on the button"><input maxLength={60} value={attrs.label} onChange={(event) => set({ label: event.target.value })} className={INPUT} /></Field>
          <LinkField label="Opens this link" hint={badLink(attrs.href)} value={attrs.href} onChange={(href) => set({ href })} />
          <Choice label="Colour" value={attrs.tone} onChange={(tone) => set({ tone })} options={[{ id: 'blue', label: 'Blue' }, { id: 'navy', label: 'Navy' }, { id: 'green', label: 'Green' }, { id: 'outline', label: 'Outline' }]} />
          <Choice label="Position" value={attrs.align} onChange={(align) => set({ align })} options={SIDES} />
        </>
      )}

      {type === 'box' && <Choice label="Colour" value={attrs.tone} onChange={(tone) => set({ tone })} options={[{ id: 'blue', label: 'Blue' }, { id: 'green', label: 'Green' }, { id: 'amber', label: 'Amber' }, { id: 'grey', label: 'Grey' }]} />}
      {type === 'newsItem' && <p className="text-sm text-slate-600">To change the wording, edit this item on the News tab.</p>}
    </section>
  );
}
