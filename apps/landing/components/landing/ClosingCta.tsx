const ASKS = [
  'What you asked Mark for, and what came back',
  'A document that should have looked different',
  'The thing you expected to find and didn’t',
];

/** The closing call to action, with the beta feedback invitation as its secondary path. */
export default function ClosingCta({ appUrl }: { appUrl: string }) {
  return (
    <section id="feedback" className="perf-section relative isolate overflow-hidden border-t border-line bg-canvas px-5 py-24 text-center sm:px-6 sm:py-28 lg:py-[140px]">
      <div className="mq-glow pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="mq-grid pointer-events-none absolute inset-0 -z-10 opacity-70" aria-hidden="true" />

      <div className="mx-auto max-w-[820px]">
        <h2 className="text-[38px] font-bold leading-[1.02] tracking-[-0.045em] text-ink-900 text-balance sm:text-[52px] lg:text-[64px] lg:leading-[0.98]">
          Put Mark on your next post.
        </h2>
        <p className="mx-auto mt-5 max-w-[520px] text-[17px] leading-[1.5] text-ink-500 text-pretty sm:text-[19px]">
          Start on the free plan, no card needed. Give him a topic and see what comes back.
        </p>
        <a
          href={appUrl}
          className="mx-auto mt-8 inline-flex min-h-12 w-full max-w-[400px] items-center justify-center gap-2 rounded-[10px] bg-accent-strong px-[30px] text-[15px] font-semibold tracking-[-0.01em] text-on-accent-strong shadow-md transition-opacity hover:opacity-90 sm:w-auto"
        >
          Start free →
        </a>
      </div>

      <div className="mx-auto mt-12 max-w-[760px] rounded-[16px] border border-line bg-surface/70 p-5 text-left sm:mt-16 sm:p-7">
        <div className="grid gap-5 sm:grid-cols-[200px_1fr] sm:gap-10">
          <div>
            <div className="text-[16px] font-semibold text-ink-900">Help shape Mark</div>
            <p className="mt-1 text-[14px] leading-[1.5] text-ink-500">
              Early users decide what lands on the status board next.
            </p>
          </div>
          <ul className="flex flex-col gap-2.5">
            <li className="text-[15px] leading-[1.45] text-ink-700 sm:hidden">
              Tell us what you asked Mark for and what you got back.
            </li>
            {ASKS.map((ask) => (
              <li key={ask} className="hidden items-start gap-3 text-[15px] leading-[1.45] text-ink-700 sm:flex">
                <span className="mt-[8px] inline-block h-[6px] w-[6px] flex-none rounded-[2px] bg-accent" aria-hidden="true" />
                {ask}
              </li>
            ))}
            <li className="sm:pl-[18px] sm:pt-1">
              <a
                href="mailto:hello@marquill.com?subject=Marquill%20beta%20feedback"
                className="inline-flex min-h-11 items-center text-[15px] font-semibold text-accent hover:text-accent-ink"
              >
                <span className="sm:hidden">Email feedback</span>
                <span className="hidden sm:inline">Send feedback to hello@marquill.com</span>
                <span aria-hidden="true" className="ml-1.5 flex-none">→</span>
              </a>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
