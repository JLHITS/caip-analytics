import { RefreshCw, Star, Trash2 } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import { formatNumber, formatTime } from '../portal/format.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, ConfirmButton, LoadState, Notice, Page, Panel, Status } from '../portal/ui';
import '../newsAndEmail/news-and-email.css';

const PATH = '/api/admin/testimonials';
const loadTestimonials = async () => (await callPrivateApi(PATH)).testimonials;

const Stars = ({ count }) => (
  <span className="ne-stars" role="img" aria-label={`${count} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map((star) => <Star key={star} size={16} data-given={star <= count} aria-hidden="true" />)}
  </span>
);

function Testimonial({ item, busy, remove }) {
  const { stars, text, name, role, displayConsent, createdAt } = item;
  const from = [name, role].filter(Boolean).join(', ');
  return (
    <li>
      <div>
        <Stars count={stars} />
        <p>{text}</p>
        {from && <p className="ne-from">— {from}</p>}
        <small className="ne-facts">
          <Status tone={displayConsent ? 'success' : 'waiting'}>{displayConsent ? 'May be shown publicly' : 'Private'}</Status>
          <span>{formatTime(createdAt)}</span>
        </small>
      </div>
      <ConfirmButton
        kind="quiet" icon={Trash2} question="Delete this testimonial?" busy={busy === item.id} disabled={Boolean(busy)}
        onConfirm={() => remove(item)} aria-label={`Delete the testimonial${from ? ` from ${from}` : ''} sent ${formatTime(createdAt)}`}
      >
        Delete
      </ConfirmButton>
    </li>
  );
}

/** What people have said about CAIP, and whether it may be quoted. */
export default function Testimonials() {
  const { data: testimonials, error, loading, reload } = useLoad(loadTestimonials);
  const task = useTask();
  const remove = ({ id }) => task.run(id, async () => {
    await callPrivateApi(PATH, { id }, { method: 'DELETE' });
    await reload();
    return 'The testimonial was deleted.';
  });

  const count = testimonials?.length;
  return (
    <Page
      title="Testimonials"
      intro="What people wrote when CAIP thanked them for coming back. Only quote the ones that may be shown publicly."
      actions={testimonials && <Button icon={RefreshCw} busy={loading} onClick={reload}>Refresh</Button>}
    >
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      <LoadState loading={loading && !testimonials} error={error} retry={reload} />
      {testimonials && (
        <Panel title={`${formatNumber(count)} testimonial${count === 1 ? '' : 's'}, ${formatNumber(testimonials.filter((item) => item.displayConsent).length)} cleared to be shown publicly`}>
          {count === 0 && <p>No testimonials submitted yet.</p>}
          <ul className="ne-list">
            {testimonials.map((item) => <Testimonial key={item.id} item={item} busy={task.busy} remove={remove} />)}
          </ul>
        </Panel>
      )}
    </Page>
  );
}
