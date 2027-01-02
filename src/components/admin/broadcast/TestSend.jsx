import { useTask } from '../portal/hooks.js';
import { Button, Notice } from '../portal/ui';
import { Field } from './ui.jsx';
import { useTestAddress } from './useTestAddress.js';

/** Sends a test to one address. `send(address)` answers with what to say when it has gone. */
export default function TestSend({ adminEmail, disabled, send }) {
  const { address, setAddress, remember } = useTestAddress(adminEmail);
  const task = useTask();
  const submit = (event) => {
    event.preventDefault();
    task.run('test', async () => {
      const done = await send(address);
      remember();
      return done;
    });
  };
  return (
    <form onSubmit={submit} className="max-w-2xl space-y-3">
      <div className="ap-form-row">
        <Field label="Send a test to"><input type="email" required value={address} onChange={(event) => setAddress(event.target.value)} /></Field>
        <Button type="submit" busy={Boolean(task.busy)} disabled={disabled}>{task.busy ? 'Sending…' : 'Send test'}</Button>
      </div>
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
    </form>
  );
}
