import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import SponsorshipPage from './components/SponsorshipPage.jsx'
import AdminPage from './components/admin/AdminPage.jsx'

// Trailing slashes are stripped so /admin and /admin/ resolve the same way.
const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/'
const isSponsorshipPage = path === '/sponsorship'
const isAdminPage = path === '/admin' || path.startsWith('/admin/')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isAdminPage ? <AdminPage /> : isSponsorshipPage ? <SponsorshipPage /> : <App />}
  </StrictMode>,
)
