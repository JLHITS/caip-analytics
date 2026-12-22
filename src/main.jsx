import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { guidePath } from './components/national/guide/paths'
import './index.css'

// Trailing slashes are stripped so /admin and /admin/ resolve the same way.
const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/'
const isSponsorshipPage = path === '/sponsorship'
const isAdminPage = path === '/admin' || path.startsWith('/admin/')

// The public video guide can run without booting Firebase or the analytics dashboard.
if (path === guidePath) document.title = 'National Demand & Capacity video guide | CAIP Analytics'
const DemandCapacityGuide = lazy(() => import('./components/national/guide/DemandCapacityGuide.jsx'))
const AdminPage = lazy(() => import('./components/admin/AdminPage.jsx'))
const SponsorshipPage = lazy(() => import('./components/SponsorshipPage.jsx'))
const App = lazy(() => import('./App.jsx'))

function resolvePage() {
  if (path === guidePath) return DemandCapacityGuide
  if (isAdminPage) return AdminPage
  if (isSponsorshipPage) return SponsorshipPage
  return App
}

const Page = resolvePage()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Page />
    </Suspense>
  </StrictMode>,
)
