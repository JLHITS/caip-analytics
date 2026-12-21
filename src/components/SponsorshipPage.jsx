import React, { useEffect } from 'react';
import { ArrowDownToLine, Mail } from 'lucide-react';
import Brand from './home/Brand';
import favicon from '../assets/favicon.ico?url';

const CONTACT_EMAIL = 'jayleathen@gmail.com';

const metricCards = [
  ['2,231', 'active web users'],
  ['5,533', 'sessions'],
  ['4,684', 'practice lookups'],
  ['1,083', 'users looked up practices'],
  ['8,277', 'tab views'],
  ['3,161', 'data-source selections'],
  ['702', 'practice-comparison actions'],
  ['256', 'CAIP AI analysis requests'],
];

const packages = [
  {
    name: 'Supporter',
    includes: 'Logo/name on About/supporters area, sponsor link and monthly aggregate usage report.',
    price: 'GBP 350/month or GBP 1,000/quarter',
  },
  {
    name: 'Founding Sponsor',
    includes: 'Supporter package plus non-intrusive "supported by" site credit, one labelled credit in platform/data-release emails when sent, and quarterly sponsor summary.',
    price: 'GBP 750/month or GBP 2,000/quarter',
  },
  {
    name: 'Category Partner',
    includes: 'Founding Sponsor package plus category exclusivity, optional co-authored resource or webinar, and sponsor CTA on supporters page.',
    price: 'GBP 1,250/month or GBP 3,500/quarter',
  },
  {
    name: 'Annual Founding Partner',
    includes: 'Founding Sponsor package for 12 months, annual impact summary and first refusal on renewal.',
    price: 'From GBP 8,000/year',
  },
];

const SponsorshipPage = () => {
  useEffect(() => {
    document.title = 'CAIP.app Sponsorship Pack';

    let icon = document.querySelector("link[rel~='icon']");
    if (!icon) {
      icon = document.createElement('link');
      icon.rel = 'icon';
      document.head.appendChild(icon);
    }
    icon.type = 'image/x-icon';
    icon.href = favicon;

    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.appendChild(robots);
    }
    robots.content = 'noindex,nofollow';
  }, []);

  return (
    <main className="caip-shell px-4 py-6 print:bg-white print:px-0 print:py-0">
      <div className="mx-auto mb-5 flex max-w-5xl print:hidden"><Brand /></div>
      <article className="mx-auto max-w-5xl rounded-2xl bg-white shadow-sm print:max-w-none print:shadow-none">
        <div className="p-6 sm:p-8 lg:p-10">
          <header className="flex flex-col gap-4 border-b-4 border-teal-400 print:border-[#005eb8] pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-3xl font-bold leading-tight tracking-tight text-[#0d1b34] sm:text-4xl print:text-[#005eb8]">CAIP.app Sponsorship Pack</h1>
              <p className="mt-2 text-base font-semibold text-slate-800">
                Keeping free primary-care analytics available without disrupting the user experience
              </p>
            </div>
            <div className="text-sm text-slate-500 sm:text-right">
              <p>Metrics: 20 Jan-19 Apr 2026</p>
              <p>Prepared: Apr 2026</p>
            </div>
          </header>

          <section className="mt-6 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-3">
              <p className="text-base leading-relaxed text-slate-800">
                CAIP.app is a free analytics tool for UK primary care teams. It helps GP practices, PCNs and ICB teams understand capacity, access, appointments, telephony, online consultation, workforce and demand data using local extracts and NHS England open data.
              </p>
              <p className="text-sm leading-relaxed text-slate-600">
                Sponsorship supports ongoing development while keeping the tool free and avoiding intrusive advertising, popups, retargeting or sponsor messages inside analysis outputs.
              </p>
            </div>
            <aside className="border border-slate-200 border-l-4 border-l-teal-700 bg-teal-50/60 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wide text-teal-800">Audience</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                GP partners, practice managers, operations leads, PCN staff, ICB primary care teams, digital access leads, analysts and other primary-care colleagues.
              </p>
            </aside>
          </section>

          <section className="mt-7">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">90-Day Engagement Snapshot</h2>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              {metricCards.map(([value, label]) => (
                <div key={label} className="border border-blue-100 bg-blue-50 p-4">
                  <p className="text-2xl font-extrabold leading-none text-[#005eb8]">{value}</p>
                  <p className="mt-2 text-xs text-slate-600">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              Additional signals: 5,280 page views, 2,420 new users, 213 average weekly active users excluding the final partial week, 387 peak weekly active users, and 1,039 disclaimer acceptances. Source: Google Analytics exports.
            </p>
          </section>

          <section className="mt-7">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">Sponsorship Packages</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-[#005eb8] text-left text-white">
                    <th className="p-3 font-semibold">Package</th>
                    <th className="p-3 font-semibold">Includes</th>
                    <th className="p-3 font-semibold">Introductory price</th>
                  </tr>
                </thead>
                <tbody>
                  {packages.map((pkg) => (
                    <tr key={pkg.name}>
                      <td className="border border-slate-200 p-3 font-bold text-slate-900">{pkg.name}</td>
                      <td className="border border-slate-200 p-3 leading-relaxed text-slate-600">{pkg.includes}</td>
                      <td className="border border-slate-200 p-3 font-bold text-slate-900">{pkg.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 border border-orange-200 border-l-4 border-l-orange-700 bg-orange-50 p-4 text-sm leading-relaxed text-orange-900">
              <strong>Recommended starting offer:</strong> a 3-month Founding Sponsor pilot at GBP 2,000. Move to Category Partner pricing where a sponsor wants exclusivity or additional resource/webinar activity. Prices are exclusive of VAT if applicable.
            </div>
          </section>

          <section className="mt-7 grid gap-5 md:grid-cols-2">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">Good Sponsor Fit</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-600">
                <li>Primary-care technology, cloud telephony and online consultation suppliers.</li>
                <li>Analytics, workforce, training, digital access and transformation organisations.</li>
                <li>Companies comfortable with transparent, non-endorsement sponsorship.</li>
              </ul>
            </div>
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">Trust Guardrails</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-600">
                <li>Sponsors have no control over CAIP.app content, methodology, rankings, AI analysis or product decisions.</li>
                <li>No personal data, email lists, practice-level leads or identifiable usage data are shared.</li>
                <li>Not suitable for direct product advertising or performance-management messaging.</li>
              </ul>
            </div>
          </section>

          <section className="mt-7">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-900">Reporting And Disclosure</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Sponsors receive aggregate monthly or quarterly reporting covering active users, sessions, page views, practice lookup volume, sponsor placement impressions/clicks where available, and relevant engagement trends.
            </p>
            <div className="mt-3 border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-600">
              <strong className="text-slate-900">Suggested disclosure:</strong> CAIP.app is supported by [Sponsor]. Sponsorship does not imply endorsement of [Sponsor] or its products. Sponsors have no control over CAIP.app content, methodology, analysis or user data.
            </div>
          </section>

          <footer className="mt-7 flex flex-col gap-3 border-t border-slate-200 pt-4 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center gap-2 font-semibold text-[#005eb8]">
              <Mail size={16} />
              {CONTACT_EMAIL}
            </a>
            <a
              href="/sponsorship/caip-sponsor-pack.pdf"
              className="inline-flex items-center gap-2 font-semibold text-[#005eb8] print:hidden"
            >
              <ArrowDownToLine size={16} />
              Download PDF
            </a>
          </footer>
        </div>
      </article>
    </main>
  );
};

export default SponsorshipPage;
