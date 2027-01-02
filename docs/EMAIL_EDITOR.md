# Emailing subscribers

**Admin > News and email > Write an email** is where you write an email to every
verified subscriber. Two other emails go to the same people:

- **News**: tick **Email it to every subscriber when I save** to send one item as
  an email of its own.
- **Subscribers > Send the monthly update**: the new data and the news on the home
  page, with a link to each person's own practice.

## Writing

- **New** starts a blank email, the QOF Compass announcement, or a round-up of
  the news on the home page.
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
test before pressing **Send to every subscriber**.

Nobody is sent the same email twice, so pressing again is safe. If some people
were missed, press **Send to the 3 who didn't get it**, there or later in **Saved
emails**. To send an email to everyone a second time, press **Use again** in
**Saved emails**, which makes a new one from it.

**Subscribers > Emails sent** lists the last 20 sends, with how many people got
each one and who it couldn't be delivered to.

## How it works

| Part | Where |
|---|---|
| Editor | `src/components/admin/broadcast/` |
| Email HTML and plain text, and the checks | `api/_lib/broadcastEmail.js` (used by both the preview and the send) |
| Sending | `api/send-broadcast.js`, `api/_lib/mailings.js` |
| Uploading pictures, saving drafts | `api/email-library.js`, `api/_lib/emailLibraryStore.js` |
| Showing pictures to inboxes | `api/email-image.js` |
| CAIP's own pictures | `public/email/` and `starters.js` |

- The editor stores JSON, not HTML. Only the blocks, colours and links listed in
  `broadcastEmail.js` can reach an email, and all text is escaped.
- Uploads are shrunk in the browser to 1200 pixels wide and 900 KB, and kept in
  `app.email_images`. An uploaded picture is never deleted, only hidden from the
  library, because emails already sent still point at it. Don't delete or rename
  files in `public/email/` for the same reason.
- Drafts and sent emails are in `app.saved_emails`. Once an email starts going out
  it can't be changed. If nobody could be sent it, it becomes a draft again.
- `app.email_deliveries` has a row for each person an email is for, marked just
  before theirs goes. So sending again, even after the server stopped part way,
  only reaches people who haven't had it. Someone whose email was going at the
  moment the server stopped isn't sent it again, because it may have arrived.
- Sending stops after four minutes, before Vercel would stop it, and says how many
  people are left.
- `app.email_dispatches` is the record shown under **Emails sent**.
