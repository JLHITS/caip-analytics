import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Mail } from 'lucide-react';
import { NHS_EMAIL_HINT } from '../../utils/nhsEmail';
import { getSite } from '../../utils/site';
import SubscribeButton from './SubscribeButton';

/** The item that a link in an email is about: /?news=<id>#caip-news */
const linkedItem = () => new URLSearchParams(window.location.search).get('news');

function NewsPanel() {
  const [items, setItems] = useState(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    let mounted = true;
    getSite()
      .then(({ news }) => {
        if (!mounted) return;
        setItems(news);
        setCurrent(Math.max(0, news.findIndex(({ id }) => id === linkedItem())));
      })
      .catch(() => { if (mounted) setItems([]); });
    return () => { mounted = false; };
  }, []);

  // A link to this section is followed before React has drawn it, so go there now.
  useEffect(() => {
    if (!items || window.location.hash !== '#caip-news') return;
    const section = document.getElementById('caip-news');
    section.focus({ preventScroll: true });
    section.scrollIntoView();
  }, [items]);

  const item = items?.[current];
  return (
    <div className="home-news-panel">
      <div className="home-section-title">
        <h2 id="news-title">News &amp; updates</h2>
        {items?.length > 1 && (
          <div className="home-paging">
            <span>{current + 1} of {items.length}</span>
            <button type="button" aria-label="Previous update"
              onClick={() => setCurrent((current + items.length - 1) % items.length)}>
              <ChevronLeft size={18} />
            </button>
            <button type="button" aria-label="Next update"
              onClick={() => setCurrent((current + 1) % items.length)}>
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
      <div aria-live="polite">
        {item ? (
          <article>
            <h3>{item.headline}</h3>
            <p>{item.body}</p>
            <SubscribeButton signupSource="home-news-panel" variant="link" label="Get news in your monthly email" />
          </article>
        ) : <p>{items ? 'No updates to show at the moment.' : 'Loading updates…'}</p>}
      </div>
    </div>
  );
}

export default function HomeNewsSubscribe() {
  return (
    <section id="caip-news" tabIndex={-1} className="home-wrap home-news" aria-labelledby="news-title">
      <NewsPanel />
      <div className="home-subscribe">
        <Mail size={26} aria-hidden="true" />
        <h3>Your monthly CAIP Analysis</h3>
        <p>Find out what changed at your practice. Get a fresh analysis by email each time NHS England releases new data.</p>
        <SubscribeButton signupSource="home-news-subscribe" label="Get monthly analysis" className="home-mail" />
        <small>{NHS_EMAIL_HINT} Unsubscribe in one click.</small>
      </div>
    </section>
  );
}
