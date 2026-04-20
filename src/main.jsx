import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import SponsorshipPage from './components/SponsorshipPage.jsx'

const isSponsorshipPage = window.location.pathname.toLowerCase() === '/sponsorship'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isSponsorshipPage ? <SponsorshipPage /> : <App />}
  </StrictMode>,
)
