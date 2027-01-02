// The email editor's calls to the server.

import { callPrivateApi } from '../../../utils/account.js';

const LIBRARY = '/api/email-library';
const SEND = '/api/send-broadcast';

/** Sending to everyone takes minutes, so losing contact does not mean that nothing went. */
export async function callToSend(path, body) {
  try {
    return await callPrivateApi(path, body);
  } catch (error) {
    if (error.status !== 0 && error.status !== 504) throw error;
    throw new Error('We lost contact while sending, so some or all of it may have gone. “Emails sent” on the Subscribers page shows how far it got.', { cause: error });
  }
}

export const listImages = async () => (await callPrivateApi(`${LIBRARY}?view=images`)).images;
export const uploadImage = async ({ data, name }) => (await callPrivateApi(LIBRARY, { action: 'upload-image', data, name })).image;
export const hideImage = (id) => callPrivateApi(LIBRARY, { action: 'hide-image', id });
export const listEmails = async () => (await callPrivateApi(`${LIBRARY}?view=emails`)).emails;
export const saveDraft = (id, email) => callPrivateApi(LIBRARY, { action: 'save-draft', id, email });
export const deleteDraft = (id) => callPrivateApi(LIBRARY, { action: 'delete-draft', id });
export const countAudience = async () => (await callPrivateApi(SEND, { dryRun: true })).targeted;
export const sendTest = (testEmail, email) => callPrivateApi(SEND, { testEmail, email });
export const sendToEveryone = (id, email) => callToSend(SEND, { id, email });
/** Send an email that has gone out to the people it did not reach. */
export const sendToTheRest = (id) => callToSend(SEND, { id, resume: true });
