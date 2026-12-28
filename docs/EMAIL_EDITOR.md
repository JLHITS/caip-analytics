# Emailing subscribers

**Admin > Management > Email subscribers** is where you write an email to every
verified subscriber.

## Writing

- **New** starts a blank email, the QOF Compass announcement, or a round-up of
  the active news items.
- Type straight into the page. The first toolbar styles the words. The second
  adds a picture, a picture with text beside it, a button, a coloured box, a
  news item or a line.
- Click a picture, button or box to change it. A picture can open a link, have a
  caption, and be small, medium or full width.
- Emails save themselves. **Saved emails** opens a draft, or starts a new email
  from one you've already sent.

## Pictures

Paste a screenshot, drop a file onto the page, or press **Picture** to choose
from this computer, CAIP's own pictures, your earlier uploads or a web address.

Always fill in the description. Many NHS inboxes hide pictures at first and show
the description instead.

Pictures in an email are public to anyone with their address. Never use one that
shows patient details.

## Sending

**Computer** and **Phone** show the exact email subscribers get. Send yourself a
test before pressing **Send to every subscriber**. An email can only be sent
once, so pressing twice is safe. To send it again, open it from **Saved emails**.

## How it works

| Part | Where |
|---|---|
| Editor | `src/components/admin/broadcast/` |
| Email HTML and plain text, and the checks | `api/_lib/broadcastEmail.js` (used by both the preview and the send) |
| Sending | `api/send-broadcast.js` |
| Uploading pictures, saving drafts | `api/email-library.js`, `api/_lib/emailLibraryStore.js` |
| Showing pictures to inboxes | `api/email-image.js` |
| CAIP's own pictures | `public/email/` and `starters.js` |

- The editor stores JSON, not HTML. Only the blocks, colours and links listed in
  `broadcastEmail.js` can reach an email, and all text is escaped.
- Uploads are shrunk in the browser to 1200 pixels wide and 900 KB, and saved in
  Firestore (`emailImages`). An uploaded picture is never deleted, only hidden
  from the library, because emails already sent still point at it. Don't delete
  or rename files in `public/email/` for the same reason.
- Drafts and sent emails are in Firestore (`savedEmails`). Neither collection can
  be read from a browser, so no rules change is needed.
- While an email is going out it's marked `sending`. If nobody could be sent it,
  it becomes a draft again. If the server stops part way, it stays `sending` and
  can't be sent again, so nobody gets it twice.
