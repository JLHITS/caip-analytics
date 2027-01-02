import { useCallback, useState } from 'react';
import { Eye, Send } from 'lucide-react';
import { callPrivateApi } from '../../../utils/account.js';
import TestSend from '../broadcast/TestSend';
import { callToSend } from '../broadcast/api.js';
import { Dialog } from '../broadcast/ui';
import { describeResult, people } from '../broadcast/words.js';
import { formatNumber } from '../portal/format.js';
import { useLoad, useTask } from '../portal/hooks.js';
import { Button, ConfirmButton, LoadState, Notice, Panel } from '../portal/ui';
import { loadMonths } from './months.js';

const PATH = '/api/send-monthly-update';
const newsItems = (count) => `${formatNumber(count)} news item${count === 1 ? '' : 's'}`;

function Preview({ month, onClose }) {
  const { data: email, error, loading, reload } = useLoad(useCallback(() => callPrivateApi('/api/preview-monthly-update', { month }), [month]));
  return (
    <Dialog title={email?.subject || `${month} update`} wide onClose={onClose}>
      <LoadState loading={loading} error={error} retry={reload} />
      {email && (
        <>
          <p className="ne-sample">As Riverside Medical Centre (C84025), a sample practice, would get it, with {newsItems(email.newsItemsIncluded)} from the home page.</p>
          <iframe title="Email preview" srcDoc={email.html} sandbox="" className="ne-preview" />
        </>
      )}
    </Dialog>
  );
}

/** Who would get it now, and who is left out. `counts` is the server's answer to a dry run. */
function Audience({ counts: { targeted, genericVariants, skippedForAnalysis, alreadySent } }) {
  return (
    <ul className="ne-audience">
      <li><strong>{targeted > 0 ? people(targeted) : 'Nobody'}</strong> would get it{genericVariants > 0 && `, ${formatNumber(genericVariants)} of them a general one because we don’t know their practice`}.</li>
      {skippedForAnalysis > 0 && <li><strong>{formatNumber(skippedForAnalysis)}</strong> left out, because they get the monthly CAIP Analysis for the same practice, with the same news.</li>}
      {alreadySent > 0 && <li><strong>{formatNumber(alreadySent)}</strong> left out, because they have already had it.</li>}
    </ul>
  );
}

/** Try the update for a month, then send it. */
function SendMonth({ month, adminEmail, onSent }) {
  const { data: counts, error, loading, reload } = useLoad(useCallback(() => callPrivateApi(PATH, { month, dryRun: true }), [month]));
  const task = useTask();
  const test = async (address) => {
    const { email } = await callPrivateApi('/api/send-test-email', { type: 'monthly-update', email: address, month });
    return `Test ${month} update sent to ${email}.`;
  };
  const send = () => task.run('send', async () => {
    try {
      const result = await callToSend(PATH, { month });
      if (result.targeted === 0) return 'Everyone who should get this has already had it.';
      const { tone, text } = describeResult(result);
      return { tone, text: `${text} It included ${newsItems(result.newsItemsIncluded)}.` };
    } finally {
      await Promise.all([reload(), onSent()]);
    }
  });
  const sending = Boolean(task.busy);
  return (
    <>
      <TestSend adminEmail={adminEmail} disabled={sending} send={test} />
      <LoadState loading={loading} error={error} retry={reload} />
      {counts && !loading && (
        <>
          <Audience counts={counts} />
          {counts.targeted > 0 && (
            <ConfirmButton kind="primary" icon={Send} question={`Send it to ${people(counts.targeted)} now?`} busy={sending} onConfirm={send}>
              {sending ? 'Sending…' : `Send to ${people(counts.targeted)}`}
            </ConfirmButton>
          )}
        </>
      )}
      {sending && <p role="status">This can take a few minutes. Keep this page open.</p>}
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
    </>
  );
}

/** Tell subscribers that a month of data is out. */
export default function MonthlyUpdate({ adminEmail, onSent }) {
  const { data: months, error, loading, reload } = useLoad(loadMonths);
  const [chosen, setChosen] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const month = chosen || months?.[0];
  return (
    <Panel
      title="Send the monthly update"
      intro="One email for each verified subscriber, with a link to their own practice, one to its AI analysis, and the news on the home page. New sign-ups get the monthly CAIP Analysis instead."
    >
      <LoadState loading={loading} error={error} retry={reload} />
      {months && (
        <div className="ne-form">
          <div className="ap-form-row">
            <label className="ap-field">
              Month of data
              <select value={month} onChange={(event) => setChosen(event.target.value)}>
                {months.map((name, index) => <option key={name} value={name}>{name}{index === 0 ? ' (latest)' : ''}</option>)}
              </select>
            </label>
            <Button icon={Eye} onClick={() => setPreviewing(true)}>Preview email</Button>
          </div>
          <SendMonth key={month} month={month} adminEmail={adminEmail} onSent={onSent} />
          {previewing && <Preview month={month} onClose={() => setPreviewing(false)} />}
        </div>
      )}
    </Panel>
  );
}
