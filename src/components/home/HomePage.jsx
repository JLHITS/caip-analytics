import { useEffect, useState } from 'react';
import HomeTiles from '../ui/HomeTiles';
import HomeNewsSubscribe from '../ui/HomeNewsSubscribe';
import { SiteHeader, SiteFooter } from './SiteChrome';

const motionQuery = '(prefers-reduced-motion: reduce)';

export default function HomePage({
  onLearnMore, onOpenFeedback, onPlay, onOpenProcessing, onOpenTestimonial, ...toolProps
}) {
  const [paused, setPaused] = useState(() => window.matchMedia(motionQuery).matches);
  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const update = () => setPaused(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return (
    <div id="caip-home" className="caip-shell caip-home print:hidden" data-paused={paused}>
      <SiteHeader onPlay={onPlay} onLearnMore={onLearnMore} onOpenFeedback={onOpenFeedback} chase={!paused} />
      <main>
        <HomeTiles {...toolProps} paused={paused} onToggleMotion={() => setPaused(value => !value)} />
        <HomeNewsSubscribe />
      </main>
      <SiteFooter onPlay={onPlay} onOpenTestimonial={onOpenTestimonial} onOpenProcessing={onOpenProcessing} />
    </div>
  );
}
