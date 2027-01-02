import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { guides } from './components/guides/paths'
import './index.css'

// Trailing slashes are stripped so /admin and /admin/ resolve the same way.
const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/'
const isSponsorshipPage = path === '/sponsorship'
const isAdminPage = path === '/admin' || path.startsWith('/admin/')

// The public video guides can run without loading the analytics dashboard.
const guidePages = {
  [guides.demandCapacity.path]: lazy(() => import('./components/guides/DemandCapacityGuide.jsx')),
  [guides.qofCompass.path]: lazy(() => import('./components/guides/QofCompassGuide.jsx')),
  [guides.reportMaker.path]: lazy(() => import('./components/guides/ReportMakerGuide.jsx')),
}
const guide = Object.values(guides).find(item => item.path === path)
if (guide) document.title = guide.documentTitle
const ReportMakerPage = lazy(() => import('./components/report-maker/ReportMakerPage.jsx'))
const AdminPage = lazy(() => import('./components/admin/AdminPage.jsx'))
const SponsorshipPage = lazy(() => import('./components/SponsorshipPage.jsx'))
const App = lazy(() => import('./App.jsx'))

function resolvePage() {
  if (guide) return guidePages[path]
  if (path === '/systmone-report-maker') return ReportMakerPage
  if (isAdminPage) return AdminPage
  if (isSponsorshipPage) return SponsorshipPage
  return App
}

const Page = resolvePage()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* Keep the HTML loading screen visible until the first page is ready. */}
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  </StrictMode>,
)
