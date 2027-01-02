import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { CircleCheck, CircleX, FilePlus2, FolderOpen, Monitor, PencilLine, Send, Smartphone, TriangleAlert, X } from 'lucide-react';
import { LABELS, broadcastEmail, emailProblems, subjectFor } from '../../../../api/_lib/broadcastEmail.js';
import { Button, Notice, Panel } from '../portal/ui';
import { saveDraft, sendTest, sendToEveryone, uploadImage } from './api.js';
import BlockSettings from './BlockSettings.jsx';
import { NewsDialog, SendDialog } from './dialogs.jsx';
import { activeBlock, edit, findUpload, insertBlock, removeBlock, setBlockAttrs } from './commands.js';
import { prepareImage } from './images.js';
import { PictureFiles, extensions } from './nodes.jsx';
import PictureDialog from './PictureDialog.jsx';
import { pictureAttrs } from './starters.js';
import { StudioContext } from './StudioContext.js';
import TestSend from './TestSend.jsx';
import Toolbar from './Toolbar.jsx';
import { Field } from './ui.jsx';
import { hasContent, newEmailId, signature, writeLocal } from './working.js';

const VIEWS = [{ id: 'write', label: 'Write', icon: PencilLine }, { id: 'computer', label: 'Computer', icon: Monitor }, { id: 'phone', label: 'Phone', icon: Smartphone }];
const SAVE_DELAY_MS = 1200;
const ALREADY_SENT = { tone: 'warning', text: 'This email has already been sent, so your changes are being kept as a new one.' };

/** The email exactly as it will be sent, with the unsubscribe link filled in for show. */
function Preview({ email, news, phone }) {
  const { subject, html } = useMemo(() => broadcastEmail({ email, news, appUrl: window.location.origin, to: 'subscriber@nhs.net', unsubscribeToken: 'preview' }), [email, news]);
  return (
    <div className="p-4 bg-slate-200 rounded-b-xl">
      <div className={`mx-auto overflow-hidden bg-white rounded-xl shadow ${phone ? 'max-w-[390px]' : 'max-w-[760px]'}`}>
        <div className="px-4 py-3 border-b border-slate-200 text-sm">
          <strong className="block">CAIP Analytics</strong>
          <span className="block font-semibold text-slate-800 truncate">{subject}</span>
          <span className="block text-slate-500 truncate">{email.previewText || email.heading}</span>
        </div>
        <iframe title={`Preview on a ${phone ? 'phone' : 'computer'}`} srcDoc={html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="block w-full h-[72vh] bg-white" />
      </div>
    </div>
  );
}

function Checks({ problems }) {
  if (!problems.length) return <p className="flex gap-2 text-sm text-emerald-800"><CircleCheck size={17} className="shrink-0 mt-0.5" />Ready to send.</p>;
  return (
    <ul className="space-y-2">
      {problems.map(({ level, text }) => (
        <li key={text} className={`flex gap-2 text-sm ${level === 'error' ? 'text-red-800' : 'text-amber-900'}`}>
          {level === 'error' ? <CircleX size={17} className="shrink-0 mt-0.5" /> : <TriangleAlert size={17} className="shrink-0 mt-0.5" />}{text}
        </li>
      ))}
    </ul>
  );
}

export default function Composer({ id: startId, initial, saved: startSaved, newsItems, adminEmail, onNew, onOpen, onSent }) {
  const [id, setId] = useState(startId);
  const [fields, setFields] = useState(() => ({ label: initial.label, heading: initial.heading, subject: initial.subject, previewText: initial.previewText }));
  const [doc, setDoc] = useState(initial.doc);
  const [view, setView] = useState('write');
  const [dialog, setDialog] = useState(null);
  const [uploads, setUploads] = useState(() => new Set());
  const [notice, setNotice] = useState(null);
  const [closedBlock, setClosedBlock] = useState(null);
  const [saved, setSaved] = useState(startSaved);
  const [saveError, setSaveError] = useState(null);
  const [testedVersion, setTestedVersion] = useState(null);
  const saving = useRef(Promise.resolve());

  const news = useMemo(() => new Map(newsItems.map((item) => [item.id, item])), [newsItems]);
  const context = useMemo(() => ({ news, uploads }), [news, uploads]);
  const email = useMemo(() => ({ ...fields, doc }), [fields, doc]);
  const version = useMemo(() => signature(email), [email]);
  const problems = useMemo(() => emailProblems(email, { news }), [email, news]);
  const blocked = problems.some((problem) => problem.level === 'error');
  const unsaved = version !== saved && hasContent(email);

  const setField = (name, value) => setFields((current) => ({ ...current, [name]: value }));

  /** Shows each picture's place at once, then fills it in when the upload finishes. */
  const addPictures = useCallback((editor, files, { at, type = 'picture', replace } = {}) => {
    setNotice(null);
    files.forEach((file, index) => {
      const uploadId = crypto.randomUUID();
      setUploads((current) => new Set(current).add(uploadId));
      const attrs = { ...pictureAttrs({ src: '' }), uploadId, frame: true };
      if (replace !== undefined) setBlockAttrs(editor, replace, { src: '', uploadId, alt: '' });
      else insertBlock(editor, { type, attrs, ...(type === 'pictureText' ? { content: [{ type: 'paragraph' }] } : {}) }, index ? {} : { at });
      prepareImage(file).then(uploadImage).then((image) => {
        const pos = findUpload(editor.state.doc, uploadId);
        if (pos !== null) setBlockAttrs(editor, pos, { src: image.src, naturalWidth: image.width, naturalHeight: image.height, uploadId: null }, { history: false });
      }).catch((problem) => {
        const pos = editor.isDestroyed ? null : findUpload(editor.state.doc, uploadId);
        if (pos !== null && replace === undefined && type === 'picture') removeBlock(editor, { pos });
        setNotice({ tone: 'error', text: problem.message });
      }).finally(() => setUploads((current) => { const next = new Set(current); next.delete(uploadId); return next; }));
    });
  }, []);

  const editorExtensions = useMemo(() => [...extensions, PictureFiles.configure({ onFiles: (target, files, at) => addPictures(target, files, { at }) })], [addPictures]);
  const editor = useEditor({
    extensions: editorExtensions,
    content: initial.doc,
    editorProps: { attributes: { 'aria-label': 'Email', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: current }) => setDoc(current.getJSON()),
  });
  const block = useEditorState({ editor, selector: ({ editor: current }) => activeBlock(current.state) });
  const blockKey = block && `${block.type}:${block.pos}`;

  // Saves run one after another so an older one can't land last.
  const save = useCallback(() => {
    const done = saving.current.then(() => saveDraft(id, email)).then(() => {
      setSaved(version);
      setSaveError(null);
    });
    saving.current = done.catch(() => {});
    return done;
  }, [id, email, version]);

  // Every change is kept in this browser straight away, then saved to CAIP once
  // typing pauses. Sending does its own saving, so nothing is saved meanwhile.
  const askingToSend = dialog?.name === 'send';
  useEffect(() => {
    writeLocal({ id, email, saved });
    if (!unsaved || askingToSend) return undefined;
    const timer = setTimeout(() => save().catch((problem) => {
      if (problem.status !== 409) {
        setSaveError(problem);
        return;
      }
      // It was sent from another tab, or while we had lost contact.
      setId((current) => (current === id ? newEmailId() : current));
      setDialog((open) => (open?.name === 'send' ? null : open));
      setNotice(ALREADY_SENT);
    }), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [id, email, saved, unsaved, askingToSend, save]);

  // An id only ever goes out once. Saving first means that it can't change while
  // the email is going out, so pressing again after losing contact is safe.
  const send = async () => {
    if (unsaved) await save();
    return sendToEveryone(id, email);
  };

  const test = async (to) => {
    const sent = await sendTest(to, email);
    setTestedVersion(version);
    return `Test sent to ${sent.email}.`;
  };
  const leave = (next) => {
    if (!unsaved || !saveError || window.confirm('This email isn’t saved yet. Leave it anyway?')) next();
  };
  const choosePicture = (picture) => {
    const attrs = pictureAttrs(picture);
    if (dialog.replace !== undefined) setBlockAttrs(editor, dialog.replace, attrs);
    else insertBlock(editor, { type: dialog.type, attrs: { ...attrs, frame: true }, ...(dialog.type === 'pictureText' ? { content: [{ type: 'paragraph' }] } : {}) });
    setDialog(null);
  };

  let status = 'Saves as you write';
  if (unsaved && saveError) status = 'Not saved to CAIP yet. It’s kept in this browser.';
  else if (unsaved) status = 'Saving…';
  else if (hasContent(email) && saved) status = 'Saved';

  return (
    <StudioContext.Provider value={context}>
      <div className="ap-actions">
        <Button icon={FilePlus2} onClick={() => leave(onNew)}>New</Button>
        <Button icon={FolderOpen} onClick={() => leave(onOpen)}>Saved emails</Button>
        <p role="status" className={saveError && unsaved ? 'text-red-700' : 'text-slate-600'}>{status}</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="bg-white border border-slate-200 rounded-xl min-w-0">
          <div className="sticky top-0 z-20 bg-white rounded-t-xl border-b border-slate-200">
            <div role="tablist" aria-label="View" className="flex gap-1 p-2">
              {VIEWS.map((item) => {
                const Icon = item.icon;
                return <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => setView(item.id)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold rounded-md ${view === item.id ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'}`}><Icon size={15} />{item.label}</button>;
              })}
            </div>
            {view === 'write' && <Toolbar editor={editor} onPicture={(type) => setDialog({ name: 'picture', type })} onNews={() => setDialog({ name: 'news' })} />}
          </div>
          {notice && (
            <div className="flex items-start gap-2 p-3">
              <div className="flex-1"><Notice tone={notice.tone}>{notice.text}</Notice></div>
              <button type="button" aria-label="Close message" onClick={() => setNotice(null)} className="p-2 rounded text-slate-500 hover:text-slate-800"><X size={16} /></button>
            </div>
          )}
          <div className="em-canvas" hidden={view !== 'write'}>
            <div className="em-card" data-label={fields.label}>
              <div className="em-label">{LABELS[fields.label].text}</div>
              <div className="em-heading" data-value={fields.heading || 'Headline'}>
                <textarea
                  rows={1} aria-label="Headline" placeholder="Headline" maxLength={200} value={fields.heading}
                  onChange={(event) => setField('heading', event.target.value.replace(/\n/g, ' '))}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); edit(editor).focus('start').run(); } }}
                />
              </div>
              <EditorContent editor={editor} className="em-body" />
            </div>
          </div>
          {view !== 'write' && <Preview email={email} news={news} phone={view === 'phone'} />}
        </div>

        <aside className="grid gap-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
          {view === 'write' && block && closedBlock !== blockKey && (
            <BlockSettings key={blockKey} editor={editor} block={block} onClose={() => setClosedBlock(blockKey)} onReplace={() => setDialog({ name: 'picture', replace: block.pos })} />
          )}
          <Panel title="In the inbox">
            <div className="grid gap-3">
              <Field label="Subject"><input value={fields.subject} maxLength={200} onChange={(event) => setField('subject', event.target.value)} placeholder={fields.heading ? subjectFor({ ...fields, subject: '' }) : 'Uses your headline'} /></Field>
              <Field label="Preview line" hint="The grey text next to the subject."><input value={fields.previewText} maxLength={200} onChange={(event) => setField('previewText', event.target.value)} placeholder={fields.heading || 'Uses your headline'} /></Field>
              <Field label="Label at the top"><select value={fields.label} onChange={(event) => setField('label', event.target.value)}>{Object.entries(LABELS).map(([name, label]) => <option key={name} value={name}>{label.text}</option>)}</select></Field>
            </div>
          </Panel>
          <Panel title="Before you send">
            <div className="grid gap-4">
              <Checks problems={problems} />
              <TestSend adminEmail={adminEmail} disabled={blocked} send={test} />
              <Button kind="primary" icon={Send} className="sm:max-xl:justify-self-start" disabled={blocked || uploads.size > 0} onClick={() => setDialog({ name: 'send' })}>Send to every subscriber</Button>
            </div>
          </Panel>
        </aside>
      </div>

      {dialog?.name === 'picture' && (
        <PictureDialog
          single={dialog.replace !== undefined || dialog.type === 'pictureText'} onChoose={choosePicture} onClose={() => setDialog(null)}
          onFiles={(files) => { addPictures(editor, files, { type: dialog.type, replace: dialog.replace }); setDialog(null); }}
        />
      )}
      {dialog?.name === 'news' && <NewsDialog newsItems={newsItems} onClose={() => setDialog(null)} onChoose={(item) => { insertBlock(editor, { type: 'newsItem', attrs: { newsId: item.id } }); setDialog(null); }} />}
      {askingToSend && <SendDialog email={email} news={news} tested={testedVersion === version} send={send} onClose={() => setDialog(null)} onSent={(result) => onSent(id, result)} />}
    </StudioContext.Provider>
  );
}
