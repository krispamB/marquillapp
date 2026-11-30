import { getFeature } from '@marquill/product';
import { changelog, liveNow, shippingNext, Eyebrow, H2, LEDE, SECTION, StatusMark } from './data';

/** True when the ledger limits a feature to paid plans. */
function paidOnly(id: string) {
  const plans = getFeature(id)?.plans;
  return !!plans && plans.length > 0 && !plans.includes('Free');
}

function PaidTag() {
  return (
    <span className="ff-mono ml-1.5 whitespace-nowrap rounded-full border border-line-strong px-1.5 py-[1px] align-[2px] text-[10.5px] uppercase tracking-[0.05em] text-ink-500">
      Paid plans
    </span>
  );
}

export default function StatusBoard() {
  const latest = changelog[0];
  return (
    <section id="status" className={SECTION}>
      <div className="mx-auto max-w-[720px] text-center">
        <Eyebrow>_ status board</Eyebrow>
        <h2 className={`mt-4 ${H2}`}>What works today. What&apos;s next.</h2>
        <p className={`mx-auto mt-4 max-w-[520px] ${LEDE}`}>
          Marquill is in public beta. Everything under Live now is in the app today.
        </p>
      </div>

      <div className="mx-auto mt-10 grid max-w-[1100px] gap-4 lg:mt-16 lg:grid-cols-[1.75fr_1fr]">
        {/* Live now */}
        <div className="rounded-[18px] border border-accent-line bg-surface p-5 shadow-sm sm:p-7">
          <div className="flex items-center gap-2.5">
            <StatusMark status="live" />
            <h3 className="ff-mono text-[12.5px] font-medium uppercase tracking-[0.08em] text-ink-900">Live now</h3>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-x-3 sm:mt-4 sm:gap-x-8">
            {liveNow.map((item) => (
              <li
                key={item.id}
                className={`flex gap-2 border-t border-line-faint py-2 sm:gap-3 sm:py-3.5 [&:nth-child(-n+2)]:border-t-0 sm:[&:last-child:nth-child(odd)]:col-span-2 ${
                  paidOnly(item.id) ? 'col-span-2 sm:col-span-1' : ''
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-[3px] flex-none" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold leading-[1.35] tracking-[-0.01em] text-ink-900 sm:text-[15px]">
                    {item.title}
                    {paidOnly(item.id) && <PaidTag />}
                  </div>
                  <p className="mt-0.5 hidden text-[14px] leading-[1.45] text-ink-500 sm:block">{item.body}</p>
                </div>
              </li>
            ))}
          </ul>

          {latest && (
            <a
              href="#changelog"
              className="group mt-3 flex min-h-11 flex-wrap items-center gap-x-2 border-t border-line-faint pt-3 sm:mt-4 sm:pt-4"
            >
              <span className="ff-mono text-[12px] text-ink-500">Latest release</span>
              <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900 group-hover:text-accent-ink">
                {latest.title} →
              </span>
            </a>
          )}
        </div>

        {/* Shipping next */}
        <div className="flex flex-col rounded-[18px] border border-dashed border-line-strong p-5 sm:p-7">
          <div className="flex items-center gap-2.5">
            <StatusMark status="next" />
            <h3 className="ff-mono text-[12.5px] font-medium uppercase tracking-[0.08em] text-ink-900">Shipping next</h3>
          </div>
          <ul className="mt-4 flex flex-col">
            {shippingNext.map((item) => (
              <li key={item.id} className="border-t border-line-faint py-3.5 first:border-t-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{item.title}</span>
                  <span className="ff-mono rounded-full border border-line-strong px-2 py-[1px] text-[11px] uppercase tracking-[0.06em] text-ink-500">
                    {item.status === 'building' ? 'In progress' : 'Planned'}
                  </span>
                </div>
                <p className="mt-0.5 text-[14px] leading-[1.45] text-ink-500">{item.body}</p>
              </li>
            ))}
          </ul>

          <div className="mt-2 border-t border-line-faint pt-4 lg:mt-auto">
            <p className="text-[14px] leading-[1.5] text-ink-500">
              The next line on this board could be yours. Tell us what you want Mark to make.
            </p>
            <a
              href="mailto:hello@marquill.com?subject=What%20Mark%20should%20do%20next"
              className="mt-1 inline-flex min-h-11 items-center gap-2 text-[14px] font-semibold text-accent transition-colors hover:text-accent-ink"
            >
              Suggest a feature →
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
