import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft, LockKeyhole, LogOut } from 'lucide-react';
import { signInAsAdmin, signOutAdmin, watchAdminSession } from '../../firebase/adminAuth';
import Brand from '../home/Brand';
import { reportMaker } from '../ui/practiceTools';
import ToolHeading from '../ui/ToolHeading';
import '../../styles/tools.css';
import './report-maker.css';

const ReportChat = lazy(() => import('./ReportChat'));

export default function ReportMakerPage() {
  const [session, setSession] = useState(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    document.title = 'SystmOne Report Maker | CAIP Analytics';
    return watchAdminSession(setSession, { googleOnly: true });
  }, []);
  const signedIn = session?.user;

  async function login() {
    setFailure('');
    setPending(true);
    try {
      await signInAsAdmin();
    } catch (err) {
      if (err.code !== 'auth/popup-closed-by-user') setFailure(err.message || 'Could not sign in with Google.');
    } finally {
      setPending(false);
    }
  }

  function endSession() {
    setSession({ user: null });
    setFailure('');
    signOutAdmin().catch(() => setFailure('Unable to sign out. Please refresh and try again.'));
  }

  return (
    <div className="caip-shell caip-tools report-maker">
      <header className="home-header">
        <div className="home-wrap home-header-inner">
          <Brand />
          <nav aria-label="Report maker navigation">
            <a href="/#practice-tools"><ArrowLeft size={16} /> Practice tools</a>
            {signedIn && <button type="button" onClick={endSession}><LogOut size={16} /> Sign out</button>}
          </nav>
        </div>
      </header>
      <main className="home-wrap tool-main">
        <ToolHeading tool={reportMaker} badge="Admin pilot">
          {reportMaker.description}
        </ToolHeading>
        {!session ? <p role="status" className="py-8">Checking administrator access…</p> : !signedIn ? (
          <section className="rm-card rm-login">
            <LockKeyhole size={27} className="text-teal-700" />
            <h2>Administrator sign-in</h2>
            <p>This tool is currently available to approved CAIP administrators. Use the same Google account you use for the admin panel.</p>
            {(failure || session.error) && <p role="alert">{failure || session.error.message}</p>}
            <button className="rm-action" disabled={pending} onClick={login}>
              {pending ? 'Signing in…' : 'Continue with Google'}
            </button>
          </section>
        ) : (
          <Suspense fallback={<p role="status" className="py-8">Loading report maker…</p>}>
            <ReportChat key={signedIn.uid} onExpired={endSession} />
          </Suspense>
        )}
      </main>
    </div>
  );
}
