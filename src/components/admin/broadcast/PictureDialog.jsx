import { useEffect, useRef, useState } from 'react';
import { ImageUp, X } from 'lucide-react';
import { pictureUrl } from '../../../../api/_lib/broadcastEmail.js';
import { hideImage, listImages } from './api.js';
import { ACCEPTED_IMAGES, measureImage } from './images.js';
import { CAIP_PICTURES } from './starters.js';
import { Dialog, Field, INPUT, Message, SECONDARY } from './ui.jsx';

function Thumbnail({ picture, onChoose, onHide }) {
  const name = picture.name || 'Picture';
  return (
    <li className="relative">
      <button type="button" onClick={() => onChoose(picture)} className="block w-full text-left rounded-lg border border-slate-200 overflow-hidden hover:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500">
        <img src={picture.src} alt="" loading="lazy" className="w-full h-28 object-cover object-left-top bg-slate-100" />
        <span className="block px-2 py-1.5 text-xs font-semibold text-slate-700 truncate">{name}</span>
      </button>
      {onHide && <button type="button" aria-label={`Take ${name} out of the library`} title="Take out of the library" onClick={() => onHide(picture)} className="absolute top-1.5 right-1.5 p-1 rounded-md bg-white/90 text-slate-600 shadow hover:text-red-700"><X size={14} /></button>}
    </li>
  );
}

/** Pick a picture: from this computer, from CAIP, from earlier uploads, or by web address. */
export default function PictureDialog({ onFiles, onChoose, onClose, single }) {
  const file = useRef(null);
  const [uploads, setUploads] = useState(null);
  const [over, setOver] = useState(false);
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    listImages().then((images) => current && setUploads(images), () => current && setUploads([]));
    return () => { current = false; };
  }, []);

  const take = (list) => {
    const files = [...list].filter((item) => item.type.startsWith('image/'));
    if (files.length) onFiles(single ? files.slice(0, 1) : files);
    else setError('That isn’t a picture. Use a PNG, JPEG, WebP or GIF.');
  };
  const hide = async (picture) => {
    setUploads((list) => list.filter((item) => item.id !== picture.id));
    await hideImage(picture.id).catch((problem) => { setError(problem.message); setUploads((list) => [picture, ...list]); });
  };
  const useAddress = async (event) => {
    event.preventDefault();
    const src = pictureUrl(address);
    if (!src) { setError('Enter the full address of a picture, starting with https://'); return; }
    try {
      onChoose({ src, ...(await measureImage(src)) });
    } catch (problem) {
      setError(problem.message);
    }
  };

  return (
    <Dialog title={single ? 'Replace picture' : 'Add a picture'} wide onClose={onClose}>
      <div className="space-y-6">
        <button
          type="button" onClick={() => file.current.click()}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(event) => { event.preventDefault(); setOver(false); take(event.dataTransfer.files); }}
          className={`w-full flex items-center justify-center gap-3 px-4 py-7 rounded-xl border-2 border-dashed text-left ${over ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-slate-50 hover:border-blue-500'}`}
        >
          <ImageUp size={24} className="text-blue-700 shrink-0" />
          <span className="text-sm text-slate-700"><strong className="block text-slate-900">Choose a picture from this computer</strong>Or drop it here. You can also paste a screenshot straight into the email.</span>
        </button>
        <input ref={file} type="file" accept={ACCEPTED_IMAGES} multiple={!single} hidden aria-label="Picture file" onChange={(event) => take(event.target.files)} />
        {error && <Message>{error}</Message>}

        <section>
          <h3 className="text-sm font-bold mb-2">CAIP pictures</h3>
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">{CAIP_PICTURES.map((picture) => <Thumbnail key={picture.id} picture={picture} onChoose={onChoose} />)}</ul>
        </section>
        {uploads?.length > 0 && (
          <section>
            <h3 className="text-sm font-bold mb-2">Your uploads</h3>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">{uploads.map((picture) => <Thumbnail key={picture.id} picture={picture} onChoose={onChoose} onHide={hide} />)}</ul>
          </section>
        )}
        <form onSubmit={useAddress} className="flex items-end gap-2">
          <div className="flex-1"><Field label="Or use a picture that’s already online"><input value={address} onChange={(event) => { setAddress(event.target.value); setError(''); }} placeholder="https://…" className={INPUT} /></Field></div>
          <button type="submit" className={SECONDARY}>Use it</button>
        </form>
      </div>
    </Dialog>
  );
}
