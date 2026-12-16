import { ExternalLink } from 'lucide-react';
import Card from '../ui/Card';
import { trackSimpleSurgeryClick } from '../../utils/practiceAccessAnalytics';

const LINKS = [
  ['free', 'https://www.simplesurgery.co/free', 'Build your own for free'],
  ['buy', 'https://www.simplesurgery.co/buy', 'Have it hosted for £199 a year'],
  ['demo', 'https://demo.simplesurgery.co', 'See a sample website'],
];

/**
 * An advert for another product from the maker of CAIP. It sits after the
 * report, is labelled as an advert, and is left out of every export. It must
 * not say or suggest that the product passes these checks: a site built with it
 * is inspected like any other.
 */
export default function SimpleSurgeryPromo({ scoreBand }) {
  return (
    <section data-report-section="simple-surgery" aria-labelledby="simple-surgery-heading" className="no-print">
      <Card className="p-5 sm:p-6">
        <p className="text-sm font-semibold text-slate-500">Advert from the maker of CAIP</p>
        <h2 id="simple-surgery-heading" className="mt-1 text-lg font-bold text-slate-900">Thinking of replacing your website?</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-700">
          Simple Surgery is an open-source website template for NHS GP practices. Staff edit it with simple forms, and it comes with draft pages for
          common topics such as appointments, prescriptions and registration.
        </p>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-700">
          Choosing it does not mean a website will pass this inspection. Your practice would still need to add its own details and check every standard above.
        </p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          {LINKS.map(([destination, href, label]) => (
            <a
              key={destination}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackSimpleSurgeryClick({ destination, scoreBand })}
              className="inline-flex min-h-8 items-center gap-1 text-sm font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {label}<ExternalLink size={13} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          ))}
        </div>
        <p className="mt-4 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600">
          Simple Surgery is an independent product. It is not affiliated with, endorsed by or supplied by NHS England or the NHS. It has no effect on this report:
          every website is checked in the same way, whoever built it.
        </p>
      </Card>
    </section>
  );
}
