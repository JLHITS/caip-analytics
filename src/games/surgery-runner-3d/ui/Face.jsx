/** Flat portraits of the heroes, drawn from the same description as the models. */
const HAIR = {
  quiff: <path d="M17 32 C12 6 66 2 63 32 C58 20 46 18 36 20 C28 21 20 24 17 32 Z" />,
  bun: (
    <>
      <circle cx="40" cy="7" r="7" />
      <path d="M17 32 C12 6 66 2 63 32 C58 20 46 18 36 20 C28 21 20 24 17 32 Z" />
    </>
  ),
  beard: (
    <>
      <path d="M18 32 C16 10 64 10 62 32 C60 24 50 20 40 20 C30 20 20 24 18 32 Z" />
      <path d="M19 38 C20 62 60 62 61 38 C56 48 48 46 40 46 C32 46 24 48 19 38 Z" />
    </>
  ),
  afro: (
    <path d="M18 34 C18 24 28 20 40 20 C52 20 62 24 62 34 C64 38 72 34 72 24 C74 8 58 -2 40 -2 C22 -2 6 8 8 24 C8 34 16 38 18 34 Z" />
  ),
  bob: (
    <path d="M16 52 C8 44 12 8 40 9 C68 8 72 44 64 52 C60 54 58 50 60 40 L60 28 C50 26 30 26 20 28 L20 40 C22 50 20 54 16 52 Z" />
  ),
  fade: <path d="M20 26 C19 8 28 5 40 5 C52 5 61 8 60 26 C54 19 26 19 20 26 Z" />,
  bald: (
    <>
      <ellipse cx="18.5" cy="35" rx="4.5" ry="8" />
      <ellipse cx="61.5" cy="35" rx="4.5" ry="8" />
      <path d="M29 45 C33 40 38 41 40 43 C42 41 47 40 51 45 C47 47 43 47 40 45 C37 47 33 47 29 45 Z" />
    </>
  ),
};

const DRESS = {
  vest: ({ trim }) => (
    <>
      <path d="M22 60 L30 80 L36 80 L29 57 Z M58 60 L50 80 L44 80 L51 57 Z" fill="#f4ff5a" />
      <path d="M34 56 L40 62 L46 56 Z" fill={trim} />
    </>
  ),
  polo: ({ trim }) => <path d="M29 56 L40 68 L51 56 L46 54 L40 60 L34 54 Z" fill={trim} />,
  tunic: ({ trim }) => <path d="M29 56 L40 70 L51 56 L46 54 L40 62 L34 54 Z M39 68 h2 v12 h-2 Z" fill={trim} />,
  suit: ({ trim, scrubs }) => (
    <>
      <path d="M30 56 L40 78 L50 56 Z" fill={scrubs} />
      <path d="M37 58 L43 58 L42 63 L45 76 L40 80 L35 76 L38 63 Z" fill={trim} />
    </>
  ),
};

export default function Face({ hero }) {
  const Dress = DRESS[hero.outfit];
  const scarf = hero.style === 'hijab';
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" className="sr3-face">
      {scarf && <path d="M40 4 C64 4 70 24 67 44 C66 60 56 68 40 68 C24 68 14 60 13 44 C10 24 16 4 40 4 Z" fill={hero.hair} />}
      <path d="M10 80 C10 60 24 56 40 56 C56 56 70 60 70 80 Z" fill={hero.coat} />
      {Dress ? <Dress {...hero} /> : <path d="M30 56 L40 72 L50 56 Z" fill={hero.scrubs} />}
      {scarf ? (
        <>
          <path d="M20 54 C30 66 50 66 60 54 C62 64 54 72 40 72 C26 72 18 64 20 54 Z" fill={hero.hair} />
          <ellipse cx="40" cy="35" rx="19" ry="21" fill={hero.skin} />
        </>
      ) : (
        <>
          <circle cx="40" cy="34" r="22" fill={hero.skin} />
          <g fill={hero.hair}>{HAIR[hero.style]}</g>
        </>
      )}
      {hero.style === 'fade' && <path d="M18 27 C28 20 52 20 62 27 L62 22 C52 15 28 15 18 22 Z" fill="#35d0ff" />}
      <circle cx="32" cy="35" r="5.4" fill="#fff" />
      <circle cx="48" cy="35" r="5.4" fill="#fff" />
      <circle cx="33" cy="35.5" r="2.7" fill="#1b2233" />
      <circle cx="47" cy="35.5" r="2.7" fill="#1b2233" />
      {hero.specs && (
        <g fill="none" stroke="#1b2233" strokeWidth="2">
          <circle cx="32" cy="35" r="7" />
          <circle cx="48" cy="35" r="7" />
          <path d="M39 35h2" />
        </g>
      )}
      <path
        d={hero.style === 'bald' ? 'M34 50 Q40 53 46 50' : 'M33 46 Q40 51 47 46'}
        stroke="#5a2a1c"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
      />
      {hero.gear === 'headset' && (
        <g fill="none" stroke="#26233a" strokeWidth="3">
          <path d="M16 34 C14 2 66 2 64 34" />
          <path d="M64 38 C63 50 54 52 48 51" strokeWidth="2" />
          <circle cx="16" cy="37" r="4" fill="#ff5fb0" />
          <circle cx="64" cy="37" r="4" fill="#ff5fb0" />
        </g>
      )}
      {hero.gear === 'stethoscope' && (
        <path
          d="M27 57 C26 70 34 74 35 78 M53 57 C54 66 52 70 50 72"
          fill="none"
          stroke="#17324f"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
