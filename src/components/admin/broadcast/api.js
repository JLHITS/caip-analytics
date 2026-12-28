import { adminFetch } from '../../../firebase/adminAuth.js';

async function request(path, body) {
  let response;
  try {
    response = await adminFetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  } catch (cause) {
    throw Object.assign(new Error('We couldn’t reach CAIP. Check your connection and try again.'), { cause, offline: true });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: response.status });
  return data;
}

const LIBRARY = '/api/email-library';
const SEND = '/api/send-broadcast';

export const listImages = async () => (await request(`${LIBRARY}?view=images`)).images;
export const uploadImage = async ({ data, name }) => (await request(LIBRARY, { action: 'upload-image', data, name })).image;
export const hideImage = (id) => request(LIBRARY, { action: 'hide-image', id });
export const listEmails = async () => (await request(`${LIBRARY}?view=emails`)).emails;
export const saveDraft = (id, email) => request(LIBRARY, { action: 'save-draft', id, email });
export const deleteDraft = (id) => request(LIBRARY, { action: 'delete-draft', id });
export const countAudience = async () => (await request(SEND, { dryRun: true })).targeted;
export const sendTest = (testEmail, email) => request(SEND, { testEmail, email });
export const sendToEveryone = (id, email) => request(SEND, { id, email });
