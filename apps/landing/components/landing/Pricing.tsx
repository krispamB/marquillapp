import { plans, faqs, highlightLabel, Eyebrow } from './data';

export default function Pricing({ appUrl }: { appUrl: string }) {
  return (
    <section id="pricing" className="perf-section border-t border-line bg-canvas px-5 py-16 sm:px-6 sm:py-20 lg:px-16 lg:py-[72px]">
      <div className="mx-auto max-w-[640px] text-center">
        <Eyebrow>_ pricing</Eyebrow>
        <h2 className="mt-3 text-[28px] font-bold leading-[1.05] tracking-[-0.03em] text-ink-900 sm:text-[36px] lg:text-[40px]">
          Free to start. Pay when you post more.
        </h2>
        <p className="mt-3.5 text-[16px] leading-[1.5] text-ink-500 sm:text-[17px]">
          Plans differ in AI credits, research, connected accounts, scheduled posts, and storage. Nothing else.
        </p>
      </div>

      <div className="mx-auto mt-11 grid max-w-[1100px] items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <div
            key={plan.name}
            className={`flex flex-col gap-4 rounded-[16px] border bg-surface p-6 shadow-sm ${
              plan.popular ? 'border-accent shadow-md ring-4 ring-accent-soft' : 'border-line'
            }`}
          >
            <div className="flex min-h-6 items-center justify-between">
              <span className="text-[15px] font-semibold text-ink-900">{plan.name}</span>
              {plan.popular && (
                <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-on-accent">
                  {highlightLabel}
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-[3px]">
              <span className="text-[36px] font-bold tabular-nums tracking-[-0.03em] text-ink-900">
                {plan.price}
              </span>
              {plan.period && <span className="text-[14px] text-ink-500">{plan.period}</span>}
            </div>

            <p className="min-h-[38px] text-[13.5px] leading-[1.45] text-ink-500">{plan.blurb}</p>

            <a
              href={appUrl}
              className={`inline-flex min-h-11 items-center justify-center rounded-[10px] text-[14px] font-semibold tracking-[-0.01em] transition-opacity hover:opacity-90 ${
                plan.popular ? 'bg-accent text-on-accent' : 'bg-ink-900 text-surface'
              }`}
              aria-label={`${plan.cta}: ${plan.name} plan`}
            >
              {plan.cta}
            </a>

            <div className="flex flex-col gap-2.5 border-t border-line-faint pt-1.5">
              {plan.features.map((feat) => (
                <div key={feat} className="flex items-center gap-2.5 text-[13.5px] text-ink-700">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="flex-none" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  {feat}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mx-auto mt-16 max-w-3xl sm:mt-20">
        <h3 className="text-center text-[22px] font-bold tracking-[-0.025em] text-ink-900 sm:text-[26px]">
          Questions before you start
        </h3>
        <dl className="mt-8 space-y-7">
          {faqs.map((faq) => (
            <div key={faq.q}>
              <dt className="text-[17px] font-semibold text-ink-900 sm:text-[18px]">{faq.q}</dt>
              <dd className="mt-2 text-[15px] leading-[1.6] text-ink-500">{faq.a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
