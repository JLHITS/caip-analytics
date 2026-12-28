// Pictures and saved emails for the admin email editor.
//
// Both live in Firestore, written only by the Admin SDK. A picture is one
// document holding its bytes, so it must fit Firestore's 1 MiB limit; the
// editor shrinks pictures before sending them here. Its id is a hash of the
// bytes, so an address never changes what it shows and the same picture is
// stored once. Pictures are never deleted, only hidden from the library,
// because emails already in people's inboxes still point at them.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { getAdminDb } from './firebaseAdmin.js';
import { readEmail } from './broadcastEmail.js';

const IMAGES = 'emailImages';
const EMAILS = 'savedEmails';
export const MAX_IMAGE_BYTES = 900_000;
const MAX_IMAGE_SIDE = 4000;

class EmailLibraryError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

export const isImageId = (value) => /^[0-9a-f]{32}$/.test(String(value));
const isEmailId = (value) => /^[A-Za-z0-9-]{8,64}$/.test(String(value));
const text = (value, max) => String(value ?? '').trim().slice(0, max);

/** The real type and size of a picture, read from its bytes rather than its name. */
export function inspectImage(bytes) {
  if (bytes.length > 24 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { type: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 10 && /^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6))) {
    return { type: 'image/gif', width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    // Walk the JPEG segments to the frame header, which holds the size.
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'image/jpeg', width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  return null;
}

const imageDetails = (id, data) => ({
  id, src: `/api/email-image?id=${id}`, name: data.name || '', width: data.width, height: data.height, createdAt: data.createdAt || null,
});

export function createEmailLibrary({ getDb = getAdminDb, now = Date.now } = {}) {
  const images = () => getDb().collection(IMAGES);
  const emails = () => getDb().collection(EMAILS);

  return {
    async saveImage({ data, name, by }) {
      if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new EmailLibraryError('That file isn’t a picture we can use.');
      const bytes = Buffer.from(data, 'base64');
      if (bytes.length > MAX_IMAGE_BYTES) throw new EmailLibraryError('That picture is too big to email. Use one under 900 KB.', 413);
      const image = inspectImage(bytes);
      if (!image?.width || !image.height) throw new EmailLibraryError('That file isn’t a picture we can use. Use a PNG, JPEG or GIF.');
      if (Math.max(image.width, image.height) > MAX_IMAGE_SIDE) throw new EmailLibraryError(`That picture is too large. Keep it under ${MAX_IMAGE_SIDE} pixels a side.`);
      const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
      const record = { ...image, name: text(name, 120), size: bytes.length, createdAt: now(), createdBy: text(by, 200), hidden: false, data: bytes };
      await images().doc(id).set(record);
      return imageDetails(id, record);
    },

    async readImage(id) {
      if (!isImageId(id)) return null;
      const snap = await images().doc(id).get();
      if (!snap.exists) return null;
      const { data, type } = snap.data();
      return { type, bytes: Buffer.from(data) };
    },

    async listImages() {
      // `select` leaves the picture bytes behind.
      const snap = await images().orderBy('createdAt', 'desc').select('name', 'width', 'height', 'createdAt', 'hidden').limit(100).get();
      return snap.docs.map((doc) => ({ doc, data: doc.data() })).filter(({ data }) => !data.hidden).map(({ doc, data }) => imageDetails(doc.id, data));
    },

    async hideImage(id) {
      if (!isImageId(id)) throw new EmailLibraryError('We couldn’t find that picture.', 404);
      await images().doc(id).update({ hidden: true });
    },

    async listEmails() {
      const snap = await emails().orderBy('updatedAt', 'desc').limit(60).get();
      return snap.docs.map((doc) => {
        const { email, ...data } = doc.data();
        return { id: doc.id, ...data, email: JSON.parse(email) };
      });
    },

    /** Saves a draft. A sent email is a record of what went out, so it can't be changed. */
    async saveDraft({ id, email, by }) {
      if (!isEmailId(id)) throw new EmailLibraryError('This draft couldn’t be saved.');
      const clean = readEmail(email);
      const ref = emails().doc(id);
      const at = now();
      await getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.data().status !== 'draft') throw new EmailLibraryError('This email has already been sent. Start a new one from it to make changes.', 409);
        tx.set(ref, { status: 'draft', heading: clean.heading, email: JSON.stringify(clean), createdAt: snap.exists ? snap.data().createdAt : at, updatedAt: at, updatedBy: text(by, 200) });
      });
      return { id, updatedAt: at };
    },

    async deleteDraft(id) {
      if (!isEmailId(id)) throw new EmailLibraryError('We couldn’t find that draft.', 404);
      const ref = emails().doc(id);
      await getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.data().status !== 'draft') throw new EmailLibraryError('Sent emails are kept as a record.', 409);
        tx.delete(ref);
      });
    },

    /** Marks the email as going out, and refuses if it already has. This is what stops a second press sending it twice. */
    async claimForSending({ id, email, by }) {
      if (!isEmailId(id)) throw new EmailLibraryError('Save this email before sending it.');
      const ref = emails().doc(id);
      const at = now();
      await getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const status = snap.exists ? snap.data().status : 'draft';
        if (status === 'sent') throw new EmailLibraryError('This email has already been sent.', 409);
        if (status === 'sending') throw new EmailLibraryError('This email is already being sent. Check recent dispatches on the Subscribers tab.', 409);
        tx.set(ref, { status: 'sending', heading: email.heading, email: JSON.stringify(email), createdAt: snap.exists ? snap.data().createdAt : at, updatedAt: at, updatedBy: text(by, 200) });
      });
    },

    /** Nobody received it, so it goes back to being a draft that can be sent again. */
    releaseToDraft: (id) => emails().doc(id).update({ status: 'draft', updatedAt: now() }),

    markSent: (id, { sent, targeted }) => emails().doc(id).update({ status: 'sent', sent, targeted, sentAt: now(), updatedAt: now() }),
  };
}
