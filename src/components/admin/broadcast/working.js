// The email being written: its identity, whether it has changed, and the copy
// kept in this browser in case the page closes before it's saved.
const LOCAL_KEY = 'caip-email-in-progress';

export const newEmailId = () => crypto.randomUUID();

const isEmptyLine = (node) => node?.type === 'paragraph' && !node.content?.length;

/** Text that differs only when the email does. The editor adds an empty last line, which doesn't count. */
export function signature({ label, heading, subject, previewText, doc }) {
  const content = [...(doc?.content || [])];
  while (isEmptyLine(content.at(-1))) content.pop();
  return JSON.stringify([label, heading, subject, previewText, content]);
}

export const hasContent = ({ heading, doc }) => Boolean(heading?.trim() || (doc?.content || []).some((node) => !isEmptyLine(node)));

export function readLocal() {
  try {
    const { id, email, saved } = JSON.parse(localStorage.getItem(LOCAL_KEY));
    return id && email?.doc?.type === 'doc' ? { id, email, saved } : null;
  } catch {
    return null;
  }
}

export function writeLocal(working) {
  try {
    if (working) localStorage.setItem(LOCAL_KEY, JSON.stringify(working));
    else localStorage.removeItem(LOCAL_KEY);
  } catch { /* A full or blocked browser store: the copy saved to CAIP still works. */ }
}
