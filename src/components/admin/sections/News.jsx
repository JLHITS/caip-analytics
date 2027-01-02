import { useState } from 'react';
import { Eye, EyeOff, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import { forgetSite } from '../../../utils/site.js';
import { sendToEveryone } from '../broadcast/api.js';
import { newsEmail } from '../broadcast/starters.js';
import { describeResult, people } from '../broadcast/words.js';
import { newEmailId } from '../broadcast/working.js';
import { formatNumber, formatTime } from '../portal/format.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Status } from '../portal/ui';
import '../newsAndEmail/news-and-email.css';

const PATH = '/api/admin/news';
const BLANK = { headline: '', body: '', active: true, priority: 0 };

const loadNews = () => callPrivateApi(PATH);

async function change(body) {
  const answer = await callPrivateApi(PATH, body);
  forgetSite();
  return answer;
}

/** Email one item to every subscriber. Each `emailId` only ever goes out once. */
async function emailNews(emailId, item) {
  let result;
  try {
    result = await sendToEveryone(emailId, newsEmail(item));
    if (result.sent === 0) throw new Error(describeResult(result).text);
  } catch (error) {
    throw new Error(`The news is saved, but emailing it went wrong. ${error.message}`, { cause: error });
  }
  const { tone, text } = describeResult(result);
  return {
    tone,
    text: `Saved. ${text}${tone === 'success' ? '' : ' To send it to them, open Saved emails on the Write an email page.'}`,
  };
}

function NewsForm({ item, subscribers, busy, save, close }) {
  const [news, setNews] = useState(() => ({ ...item, priority: String(item.priority) }));
  const [emailIt, setEmailIt] = useState(false);
  const set = (part) => setNews((before) => ({ ...before, ...part }));
  const submit = (event) => {
    event.preventDefault();
    save({ ...news, priority: Number(news.priority) }, emailIt);
  };
  return (
    <form className="ne-form" onSubmit={submit}>
      <label className="ap-field">Headline<input required maxLength={120} value={news.headline} onChange={(event) => set({ headline: event.target.value })} /></label>
      <label className="ap-field">News<textarea required rows={4} maxLength={500} value={news.body} onChange={(event) => set({ body: event.target.value })} /></label>
      <label className="ap-field ne-priority">
        Priority
        <small>The highest number is shown first.</small>
        <input type="number" min={0} max={99} value={news.priority} onChange={(event) => set({ priority: event.target.value })} />
      </label>
      <label className="ap-check"><input type="checkbox" checked={news.active} onChange={(event) => set({ active: event.target.checked })} />Show it on the home page</label>
      <label className="ap-check">
        <input type="checkbox" checked={emailIt} onChange={(event) => setEmailIt(event.target.checked)} />
        <span>
          Email it to every subscriber when I save
          <small>Sends one email about this item to {people(subscribers)} straight away.</small>
        </span>
      </label>
      <div className="ap-actions">
        <Button kind="primary" type="submit" busy={busy}>
          {emailIt ? (busy ? 'Saving and sending…' : 'Save and email subscribers') : 'Save'}
        </Button>
        <Button onClick={close} disabled={busy}>Cancel</Button>
      </div>
      {busy && emailIt && <p role="status">This can take a few minutes. Keep this page open.</p>}
    </form>
  );
}

function NewsItem({ item, task, act, edit }) {
  const { id, headline, body, active, priority, createdAt, updatedAt } = item;
  const busy = Boolean(task.busy);
  return (
    <li>
      <div>
        <strong>{headline}</strong>
        <p>{body}</p>
        <small className="ne-facts">
          <Status tone={active ? 'success' : 'waiting'}>{active ? 'Shown' : 'Hidden'}</Status>
          <span>Priority {priority}</span>
          <span>Added {formatTime(createdAt)}</span>
          {updatedAt !== createdAt && <span>Changed {formatTime(updatedAt)}</span>}
        </small>
      </div>
      <div className="ap-actions">
        {active
          ? <Button kind="quiet" icon={EyeOff} busy={task.busy === `hide-${id}`} disabled={busy} onClick={() => act('hide', item, 'Visitors can’t see it now.')} aria-label={`Hide ${headline}`}>Hide</Button>
          : <Button kind="quiet" icon={Eye} busy={task.busy === `show-${id}`} disabled={busy} onClick={() => act('show', item, 'It’s on the home page now.')} aria-label={`Show ${headline}`}>Show</Button>}
        <Button kind="quiet" icon={Pencil} disabled={busy} onClick={() => edit(item)} aria-label={`Edit ${headline}`}>Edit</Button>
        <ConfirmButton kind="quiet" icon={Trash2} question="Delete this item?" busy={task.busy === `delete-${id}`} disabled={busy} onConfirm={() => act('delete', item, 'The item was deleted.')} aria-label={`Delete ${headline}`}>Delete</ConfirmButton>
      </div>
    </li>
  );
}

/** The notices on the home page. */
export default function News() {
  const { data, error, loading, reload } = useLoad(loadNews);
  const [editing, setEditing] = useState(null);
  const task = useTask();

  const edit = (item) => {
    task.clear();
    setEditing({ item, title: item.id ? 'Change this news' : 'Add news', emailId: newEmailId() });
  };
  const save = (news, emailIt) => task.run('save', async () => {
    const { item } = await change({ action: 'save', item: { ...news, id: editing.item.id } });
    // If the email fails the form stays open, and saving again changes this item
    // instead of adding another.
    setEditing((before) => ({ ...before, item }));
    await reload();
    const emailed = emailIt && await emailNews(editing.emailId, item);
    setEditing(null);
    return emailed || (item.active ? 'Saved. It’s on the home page now.' : 'Saved. Visitors can’t see it until you show it.');
  });
  const act = (action, { id }, done) => task.run(`${action}-${id}`, async () => {
    await change({ action, id });
    await reload();
    return done;
  });

  return (
    <Page
      title="News"
      intro="Notices on the home page. Subscribers get them in their monthly emails too."
      actions={data && !editing && (
        <>
          <Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>
          <Button kind="primary" icon={Plus} onClick={() => edit(BLANK)}>Add news</Button>
        </>
      )}
    >
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {!editing && <LoadState loading={loading && !data} error={error} retry={reload} />}
      {editing && (
        <Panel title={editing.title}>
          <NewsForm item={editing.item} subscribers={data.subscribers} busy={Boolean(task.busy)} save={save} close={() => setEditing(null)} />
        </Panel>
      )}
      {data && !editing && (
        <Panel title={`${formatNumber(data.news.length)} news item${data.news.length === 1 ? '' : 's'}, ${formatNumber(data.news.filter(({ active }) => active).length)} shown to visitors`}>
          {data.news.length === 0 && <p>Nothing here yet. Press “Add news” to write the first one.</p>}
          <ul className="ne-list">
            {data.news.map((item) => <NewsItem key={item.id} item={item} task={task} act={act} edit={edit} />)}
          </ul>
        </Panel>
      )}
    </Page>
  );
}
