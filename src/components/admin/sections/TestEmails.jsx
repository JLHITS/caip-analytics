import { useState } from 'react';
import { callPrivateApi } from '../../../utils/account.js';
import { getSite } from '../../../utils/site.js';
import TestSend from '../broadcast/TestSend';
import { Page, Panel } from '../portal/ui';
import '../newsAndEmail/news-and-email.css';

const EMAILS = [
  { type: 'sign-in-code', name: 'Sign-in code', about: 'The code for signing in, with the newest news from the home page.' },
  { type: 'analysis-code', name: 'Confirmation code', about: 'The code that confirms someone wants a monthly CAIP Analysis, with the same news.' },
  { type: 'verification', name: 'Verification email', about: 'What someone gets after signing up, to confirm their address.' },
  { type: 'monthly-update', name: 'Monthly update', about: 'The new data and the news that subscribers get each month.' },
];

export default function TestEmails({ admin }) {
  const [chosen, setChosen] = useState(EMAILS[0].type);
  const send = async (address) => {
    const { latestMonth } = await getSite();
    const { label, email } = await callPrivateApi('/api/send-test-email', { type: chosen, email: address, month: latestMonth || undefined });
    return `${label} sent to ${email}.`;
  };
  return (
    <Page title="Test emails" intro="Send yourself one of CAIP’s emails, filled in with a sample practice. No subscriber records are created or changed.">
      <Panel>
        <fieldset className="ne-emails">
          <legend>Which email</legend>
          {EMAILS.map(({ type, name, about }) => (
            <label key={type} className="ap-check">
              <input type="radio" name="test-email" checked={chosen === type} onChange={() => setChosen(type)} />
              <span>{name}<small>{about}</small></span>
            </label>
          ))}
        </fieldset>
        <TestSend adminEmail={admin.email} send={send} />
      </Panel>
    </Page>
  );
}
