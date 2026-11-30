import { plans, faqs, highlightLabel, Eyebrow, H2, LEDE, SECTION, type PlanLimits } from './data';
import PlanTaxEstimate from './PlanTaxEstimate';

function Check() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-[2px] flex-none" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

const ROWS: { label: string; value: (l: PlanLimits) => string }[] = [
  { label: 'AI credits a month', value: (l) => l.credits },
  { label: 'Web research', value: (l) => (l.research ? '✓' : '—') },
  { label: 'Accounts', value: (l) => String(l.accounts) },
  { label: 'Scheduled posts', value: (l) => String(l.scheduled) },
  { label: 'Storage', value: (l) => l.storage },
];

/** Phones: one compact table instead of four tall cards. */
function ComparisonTable() {
  return (
    <div className="mx-auto mt-8 overflow-hidden rounded-[16px] border border-line bg-surface sm:hidden">
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">Plan limits compared</caption>
        <colgroup>
          <col className="w-[84px]" />
        </colgroup>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="p-2.5 align-bottom text-[11px] font-normal text-ink-500">
              <span className="sr-only">Limit</span>
            </th>
            {plans.map((plan) => (
              <th
                key={plan.name}
                scope="col"
                className={`px-1 pb-2.5 pt-3 text-center align-top ${plan.popular ? 'bg-accent-tint' : ''}`}
              >
                <span className="flex min-h-[34px] items-end justify-center text-[13px] font-semibold leading-[1.15] text-ink-900">{plan.name}</span>
                <span className="mt-1 block text-[16px] font-bold tabular-nums tracking-[-0.02em] text-ink-900">{plan.price}</span>
                <span className="block text-[11px] leading-[1.4] text-ink-700">{plan.period ? '/mo + tax' : 'free'}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.label} className="border-t border-line-faint first:border-t-0">
              <th scope="row" className="py-2.5 pl-3 pr-1 text-[12.5px] font-medium leading-[1.3] text-ink-500">
                {row.label}
              </th>
              {plans.map((plan) => {
                const v = row.value(plan.limits);
                return (
                  <td
                    key={plan.name}
                    className={`px-1 py-2.5 text-center tabular-nums leading-[1.2] ${v === 'Unlimited' ? 'text-[12px] tracking-[-0.01em]' : 'text-[14px]'} ${v === '—' ? 'text-ink-500' : 'text-ink-900'} ${plan.popular ? 'bg-accent-tint font-semibold' : ''}`}
                  >
                    {v === '✓' ? (
                      <span className="inline-flex justify-center" role="img" aria-label="Included"><Check /></span>
                    ) : v === '—' ? (
                      <span aria-label="Not included">—</span>
                    ) : (
                      v
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-3 py-2.5 text-[12.5px] text-ink-500">
        <span className="font-semibold text-accent-ink">{plans.find((p) => p.popular)?.name}</span> is {highlightLabel.charAt(0).toLowerCase() + highlightLabel.slice(1)}.
      </p>
    </div>
  );
}

export default function Pricing({ appUrl }: { appUrl: string }) {
  return (
    <section id="pricing" className={SECTION}>
      <div className="mx-auto max-w-[720px] text-center">
        <Eyebrow>_ pricing</Eyebrow>
        <h2 className={`mt-4 ${H2}`}>Start free. Upgrade when you post more.</h2>
        <p className={`mx-auto mt-4 max-w-[560px] ${LEDE}`}>
          Every account starts on Free. Upgrade any time from Billing in the app. Plans differ only in the
          limits below.
        </p>
        <a
          href={appUrl}
          className="mx-auto mt-6 flex min-h-12 w-full max-w-[400px] items-center justify-center rounded-[10px] bg-accent-strong px-[30px] text-[15px] font-semibold tracking-[-0.01em] text-on-accent-strong shadow-md transition-opacity hover:opacity-90 sm:inline-flex sm:w-auto"
        >
          Start free →
        </a>
      </div>

      <ComparisonTable />

      <div className="mx-auto mt-10 hidden max-w-[1100px] gap-4 sm:grid sm:grid-cols-2 lg:mt-12 lg:grid-cols-4">
        {plans.map((plan) => (
          <div
            key={plan.name}
            className={`relative flex flex-col gap-3 rounded-[16px] border bg-surface p-5 sm:gap-4 sm:p-6 ${
              plan.popular ? 'border-accent shadow-md ring-4 ring-accent-soft' : 'border-line shadow-sm'
            }`}
          >
            <div className="flex items-start justify-between gap-3 sm:flex-col sm:items-stretch sm:gap-4">
              <div className="flex min-h-6 items-center justify-between">
                <span className="text-[16px] font-semibold text-ink-900">{plan.name}</span>
                {plan.popular && (
                  <span className="absolute -top-3 left-5 rounded-full border border-accent-line bg-[#17213a] px-2.5 py-[3px] text-[11.5px] font-semibold text-accent-ink sm:static sm:border-0 sm:bg-accent-soft">
                    {highlightLabel}
                  </span>
                )}
              </div>
              <div>
                <div className="flex items-baseline gap-[3px]">
                  <span className="text-[30px] font-bold tabular-nums tracking-[-0.03em] text-ink-900 sm:text-[38px]">
                    {plan.price}
                  </span>
                  {plan.period && <span className="text-[14px] text-ink-500">{plan.period}</span>}
                </div>
                {plan.period ? (
                  <PlanTaxEstimate priceId={plan.paddlePriceId} listedPrice={plan.price} className="mt-1 block text-[13px] tabular-nums text-ink-500" />
                ) : (
                  <span aria-hidden="true" className="mt-1 block text-[13px]">&nbsp;</span>
                )}
              </div>
            </div>

            <p className="text-[14px] leading-[1.45] text-ink-500 sm:min-h-[40px]">{plan.blurb}</p>

            <ul className="flex flex-col gap-y-1.5 border-t border-line-faint pt-3.5 sm:order-last sm:gap-y-2.5 sm:pt-4">
              {plan.features.map((feat) => (
                <li key={feat} className="flex items-start gap-2.5 text-[14px] leading-[1.35] text-ink-700">
                  <Check />
                  {feat.charAt(0).toUpperCase() + feat.slice(1)}
                </li>
              ))}
            </ul>

          </div>
        ))}
      </div>

      <div className="mx-auto mt-14 max-w-[760px] sm:mt-20 lg:mt-28">
        <h3 className="text-center text-[24px] font-bold tracking-[-0.03em] text-ink-900 sm:text-[30px]">
          Questions before you start
        </h3>
        <div className="mt-6 border-b border-line sm:mt-8">
          {faqs.map((faq) => (
            <details key={faq.q} className="group border-t border-line">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[16px] font-semibold text-ink-900 sm:text-[17px] [&::-webkit-details-marker]:hidden">
                {faq.q}
                <span className="relative h-4 w-4 flex-none text-ink-500" aria-hidden="true">
                  <span className="absolute left-0 top-1/2 h-[1.5px] w-4 -translate-y-1/2 bg-current" />
                  <span className="absolute left-1/2 top-0 h-4 w-[1.5px] -translate-x-1/2 bg-current transition-transform group-open:scale-y-0" />
                </span>
              </summary>
              <p className="pb-5 pr-8 text-[15px] leading-[1.6] text-ink-500">{faq.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
