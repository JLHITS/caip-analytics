import { Suspense, lazy, useState } from 'react';
import { ExternalLink, Sparkles } from 'lucide-react';
import { reportMaker } from '../../ui/practiceTools';
import ExperimentalBadge from '../../ui/ExperimentalBadge';
import { Button, Loading, Page, Panel } from '../portal/ui';

const TemplateCreator = lazy(() => import('../SystmOneTemplateCreator'));

/** Tools only administrators can use while they are being tried out. */
export default function SystmOneTools() {
  // Once opened it stays on the page, so that closing it loses nothing.
  const [opened, setOpened] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <Page title="SystmOne tools" intro="Only administrators can use these while they are being tried out.">
      <Panel
        title="Template creator" intro="Describe a template, review its layout and download a SystmOne XML file to start from."
        actions={<Button kind="primary" icon={Sparkles} onClick={() => { setOpened(true); setOpen(true); }}>Open template creator</Button>}
      />
      <Panel
        title={<>{reportMaker.title} <ExperimentalBadge /></>} intro={reportMaker.description}
        actions={<a className="ap-button ap-button-plain" href={reportMaker.href}><ExternalLink size={15} aria-hidden="true" /> Open Report Maker</a>}
      />
      {opened && (
        <Suspense fallback={<Loading />}>
          <TemplateCreator isOpen={open} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </Page>
  );
}
