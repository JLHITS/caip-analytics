import './home.css';

export default function Brand({ onNavigate, href = '/', compact = false }) {
  return (
    <a className="home-brand" href={href} onClick={onNavigate} aria-label="CAIP Analytics home">
      <svg viewBox="0 0 106 88" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="caip-silk" x1="0" y1="1" x2="0.85" y2="0.2">
            <stop stopColor="#387aff" />
            <stop offset=".55" stopColor="#32d6fc" />
            <stop offset="1" stopColor="#61ffe0" />
          </linearGradient>
          <linearGradient id="caip-bars" x1="0" y1="1" x2=".75" y2=".2">
            <stop stopColor="#6176ff" />
            <stop offset="1" stopColor="#39d5ff" />
          </linearGradient>
        </defs>
        <g fill="url(#caip-bars)">
          <rect x="57" y="56" width="12" height="26" rx="3" />
          <rect x="72" y="45" width="12" height="33" rx="3" />
          <rect x="87" y="29" width="12" height="41" rx="3" />
          <path d="M50 83Q77 77 99 66Q81 87 50 83" />
        </g>
        <g className="home-flight">
          <circle cx="86" cy="11" r="8" fill="#83fce5" />
          <path fill="url(#caip-silk)" d="M47 31Q69 15 81 21C89 25 93 15 103 22Q100 28 95 27Q87 26 81 29Q83 23 72 24Q64 24 47 31" />
          <path className="home-cape" fill="url(#caip-silk)"
            d="M2 53C10 36 26 48 47 31Q65 23 77 25C62 33 48 75 40 77C22 79 23 48 2 53Z" />
        </g>
      </svg>
      {!compact && <span><strong>CAIP</strong> Analytics</span>}
    </a>
  );
}
