import { lazy, Suspense, useEffect } from 'react';
import { ArrowLeft, LogOut } from 'lucide-react';
import { signOut } from '../../utils/account.js';
import AdminGate from '../account/AdminGate';
import { useAccount } from '../account/useAccount.js';
import Brand from '../home/Brand';
import { reportMaker } from '../ui/practiceTools';
import ToolHeading from '../ui/ToolHeading';
import ExperimentalBadge from '../ui/ExperimentalBadge';
import '../../styles/tools.css';
import './report-maker.css';

const ReportChat = lazy(() => import('./ReportChat'));
const endSession = () => signOut().catch(() => {});

export default function ReportMakerPage() {
  const account = useAccount();
  useEffect(() => { document.title = 'SystmOne Report Maker | CAIP Analytics'; }, []);

  return (
    <div className="caip-shell caip-tools report-maker">
      <header className="home-header">
        <div className="home-wrap home-header-inner">
          <Brand />
          <nav aria-label="Report maker navigation">
            <a href="/#practice-tools"><ArrowLeft size={16} /> Practice tools</a>
            {account && <button type="button" onClick={endSession}><LogOut size={16} /> Sign out</button>}
          </nav>
        </div>
      </header>
      <main className="home-wrap tool-main">
        <ToolHeading tool={reportMaker} badge={<ExperimentalBadge />}>
          {reportMaker.description}
        </ToolHeading>
        <AdminGate title="Administrator sign-in">
          {(admin) => (
            <Suspense fallback={<p role="status" className="py-8">Loading report maker…</p>}>
              <ReportChat key={admin.email} onExpired={endSession} />
            </Suspense>
          )}
        </AdminGate>
      </main>
    </div>
  );
}
