import { Suspense, useCallback, useEffect, useState } from 'react';
import { ExternalLink, LogOut, Menu } from 'lucide-react';
import { signOut } from '../../utils/account.js';
import AdminGate from '../account/AdminGate';
import { useAccount } from '../account/useAccount.js';
import Brand from '../home/Brand';
import { GROUPS, SECTIONS } from './portal/sections.js';
import { Loading } from './portal/ui';
import './portal/portal.css';

const currentPath = () => window.location.pathname.toLowerCase().replace(/^\/admin\/?/, '').replace(/\/+$/, '');

/** Which section the address points at, kept in step with the browser's back button. */
function useSection() {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const follow = () => setPath(currentPath());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  const go = useCallback((next) => {
    window.history.pushState(null, '', next ? `/admin/${next}` : '/admin');
    setPath(next);
    window.scrollTo(0, 0);
  }, []);
  return [SECTIONS.find((section) => section.path === path) || SECTIONS[0], go];
}

function Navigation({ current, go, open }) {
  const follow = (event, path) => {
    // Leave "open in a new tab" to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(path);
  };
  return (
    <nav id="admin-navigation" className="ap-nav" aria-label="Admin sections" data-open={open}>
      <div className="ap-nav-inner">
        {GROUPS.map((group) => (
          <div key={group.label}>
            <h2>{group.label}</h2>
            {group.sections.map(({ path, label, icon }) => {
              const Icon = icon;
              return (
                <a key={path} href={path ? `/admin/${path}` : '/admin'} aria-current={path === current.path ? 'page' : undefined} onClick={(event) => follow(event, path)}>
                  <Icon size={17} aria-hidden="true" /> {label}
                </a>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

/** CAIP's admin portal: its own site at /admin, open to administrators only. */
export default function AdminPage() {
  const account = useAccount();
  const [section, go] = useSection();
  const [open, setOpen] = useState(false);
  const isAdmin = Boolean(account?.isAdmin);
  const Section = section.page;

  useEffect(() => { document.title = `${isAdmin ? `${section.label} | ` : ''}CAIP Admin`; }, [isAdmin, section]);

  return (
    <div className="caip-shell ap-portal">
      <header className="ap-top">
        {isAdmin && (
          <button type="button" className="ap-nav-toggle" aria-expanded={open} aria-controls="admin-navigation" onClick={() => setOpen(!open)}>
            <Menu size={19} aria-hidden="true" /> Menu
          </button>
        )}
        <Brand compact href="/admin" />
        <h1>CAIP Admin</h1>
        <div className="ap-top-account">
          {account && <span>{account.email}</span>}
          <a href="/"><ExternalLink size={15} aria-hidden="true" /> <span>View site</span></a>
          {account && <button type="button" onClick={() => signOut()}><LogOut size={15} aria-hidden="true" /> Sign out</button>}
        </div>
      </header>
      {isAdmin && <Navigation current={section} open={open} go={(path) => { setOpen(false); go(path); }} />}
      <main className="ap-main" style={isAdmin ? undefined : { gridColumn: '1 / -1' }}>
        <AdminGate title="Sign in to CAIP Admin">
          {(admin) => (
            <Suspense key={section.path} fallback={<Loading />}>
              <Section admin={admin} go={go} />
            </Suspense>
          )}
        </AdminGate>
      </main>
    </div>
  );
}
