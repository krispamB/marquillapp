import MarquillMark from '../brand/MarquillMark';
import { BetaBadge, Icon, MarkCursor, StatusMark } from './data';
import DesignSystemPreview from './DesignSystemPreview';
import ProductHuntBadge from './ProductHuntBadge';

const TILE =
  'animate-mq-float flex h-20 w-20 items-center justify-center rounded-[22px] border border-white/10 bg-[#101012] shadow-[0_18px_44px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] xl:h-24 xl:w-24 xl:rounded-[26px]';

type StepState = 'done' | 'active' | 'pending';

// `short` is the phone copy, one line at 390px.
const PROGRESS: { label: string; detail: string; short: string; state: StepState }[] = [
  { label: 'Research', detail: 'Searched the web for sources · paid plans', short: 'Web sources · paid plans', state: 'done' },
  { label: 'Generate', detail: 'Writing 6 slides in Broadside', short: '6 slides in Broadside', state: 'active' },
  { label: 'Render', detail: 'Check the layout, then export the PDF', short: 'Layout check, then PDF', state: 'pending' },
  { label: 'Schedule', detail: 'Tue 9:00 AM · Company page', short: 'Tue 9:00 AM', state: 'pending' },
];

function StepIcon({ state }: { state: StepState }) {
  if (state === 'done') {
    return (
      <span className="inline-flex h-5 w-5 flex-none items-center justify-center rounded-full bg-accent text-on-accent" aria-hidden="true">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span className="relative inline-flex h-5 w-5 flex-none items-center justify-center rounded-full border-[1.5px] border-accent" aria-hidden="true">
        <span className="animate-mq-pulse h-2 w-2 rounded-full bg-accent" />
      </span>
    );
  }
  return <span className="inline-flex h-5 w-5 flex-none rounded-full border-[1.5px] border-dashed border-ink-300" aria-hidden="true" />;
}

/** Floating tiles: things Mark makes and where they go. Desktop only. */
function HeroTiles() {
  return (
    <div className="pointer-events-none absolute inset-0 z-0 mx-auto hidden max-w-[1320px] lg:block" aria-hidden="true">
      <div className="absolute left-2 top-[96px] -rotate-6 xl:left-6">
        <div className={`${TILE} p-[21px] xl:p-[25px]`} style={{ animationDuration: '7.5s', animationDelay: '-1.2s' }}>
          <img src="/linkedIn/LinkedIn_Symbol_0.svg" alt="" className="h-full w-full" />
        </div>
      </div>

      <div className="absolute right-2 top-[84px] rotate-6 xl:right-6">
        <div className={`${TILE} p-[11px] xl:p-[13px]`} style={{ animationDuration: '8.6s', animationDelay: '-4.1s' }}>
          <DesignSystemPreview id="broadside" className="h-full w-auto rounded-[5px]" />
        </div>
      </div>

      <div className="absolute left-8 top-[392px] rotate-[5deg] xl:left-16 xl:top-[404px]">
        <div className={`${TILE} flex-col gap-[6px] px-[15px] xl:gap-[7px] xl:px-[18px]`} style={{ animationDuration: '9.2s', animationDelay: '-2.8s' }}>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`flex h-[12px] w-full items-center justify-end rounded-full pr-[3px] xl:h-[14px] ${
                i === 1 ? 'bg-accent' : 'border-[1.5px] border-accent/55'
              }`}
            >
              {i === 1 && (
                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              )}
            </span>
          ))}
        </div>
      </div>

      <div className="absolute right-8 top-[404px] -rotate-[7deg] xl:right-16 xl:top-[420px]">
        <div className={`${TILE} relative text-ink-700`} style={{ animationDuration: '8.1s', animationDelay: '-5.6s' }}>
          <Icon paths={['M3 5h18v16H3z', 'M16 3v4', 'M8 3v4', 'M3 10h18']} size={40} />
          <span className="absolute right-[18px] top-[17px] h-3 w-3 rounded-full bg-accent ring-4 ring-[#101012] xl:right-[22px] xl:top-[21px]" />
        </div>
      </div>
    </div>
  );
}

function PromptBar() {
  return (
    <div className="flex items-center gap-3 rounded-[14px] border border-line-strong bg-surface p-3 pl-4 text-left shadow-md">
      <MarquillMark size={30} title="" />
      <span className="min-w-0 flex-1 text-[14.5px] leading-[1.4] text-ink-700 sm:text-[15.5px]">
        Turn my launch notes into a 6&#8209;slide carousel
        <MarkCursor />
      </span>
      <span className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-[10px] bg-ink-900 text-surface">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </span>
    </div>
  );
}

/** Progress card. Below lg it also carries the output thumbnail, so phones read work → result in one card. */
function ProgressCard() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[14px] border border-line bg-surface text-left shadow-lg">
      <div className="flex items-center gap-3 border-b border-line-faint px-4 py-3">
        <DesignSystemPreview id="broadside" className="w-11 flex-none rounded-[4px] shadow-md lg:hidden" />
        <div className="min-w-0 flex-1 lg:flex lg:items-center">
          <div className="text-[14px] font-semibold text-ink-900 lg:hidden">The week after launch</div>
          <div className="hidden text-[14px] font-semibold text-ink-900 lg:block">Mark is working</div>
          <div className="ff-mono mt-0.5 text-[12px] text-ink-500 lg:hidden">Mark is working · Broadside</div>
        </div>
        <span className="ff-mono hidden rounded-full border border-line bg-surface-2 px-2 py-[2px] text-[12px] text-ink-500 lg:inline-flex">
          Step 2 of 4
        </span>
      </div>
      <ol className="flex flex-1 flex-col justify-center gap-3 px-4 py-3.5 lg:gap-4 lg:py-4">
        {PROGRESS.map((step) => (
          <li key={step.label} className="flex items-start gap-3">
            <StepIcon state={step.state} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className={`flex-none text-[14px] font-semibold ${step.state === 'pending' ? 'text-ink-400' : 'text-ink-900'}`}>
                  {step.label}
                </span>
                <span className={`min-w-0 truncate text-[13px] sm:text-[13.5px] ${step.state === 'active' ? 'text-ink-700' : 'text-ink-500'}`}>
                  <span className="sm:hidden">{step.short}</span>
                  <span className="hidden sm:inline">{step.detail}</span>
                </span>
              </div>
              {step.state === 'active' && (
                <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-accent-soft" aria-hidden="true">
                  <div className="animate-mq-sweep h-full w-2/5 rounded-full bg-accent" />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The document Mark is making, so the hero shows the output as well as the work. */
function OutputCard() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[14px] border border-line bg-surface text-left shadow-lg">
      <div className="flex flex-1 items-center justify-center bg-canvas-sub px-12 pb-5 pt-5">
        <div className="relative w-full max-w-[176px]">
          <div className="absolute inset-0 translate-x-[12px] translate-y-[5px] rotate-[4deg] rounded-[6px] bg-[#e0352b] opacity-90 shadow-md" aria-hidden="true" />
          <div className="absolute inset-0 translate-x-[6px] translate-y-[3px] rotate-[2deg] rounded-[6px] bg-[#efe9dc] shadow-md" aria-hidden="true" />
          <DesignSystemPreview id="broadside" className="relative rounded-[6px] shadow-lg" />
        </div>
      </div>
      <div className="border-t border-line-faint px-4 py-3">
        <div className="text-[14px] font-semibold text-ink-900">The week after launch</div>
        <div className="ff-mono mt-0.5 whitespace-nowrap text-[12px] text-ink-500">Document · Broadside · 1 / 6</div>
      </div>
    </div>
  );
}

export default function Hero({ appUrl }: { appUrl: string }) {
  return (
    <section id="top" className="relative isolate overflow-hidden bg-canvas px-5 pb-14 pt-8 text-center sm:px-6 sm:pb-20 sm:pt-16 lg:px-8 lg:pb-28 lg:pt-20">
      <div className="mq-glow pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="mq-grid pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />

      <HeroTiles />

      <div className="relative z-10 mx-auto max-w-[1040px]">
        <BetaBadge>Free plan, no card</BetaBadge>

        <h1 className="mx-auto mt-5 max-w-[960px] sm:mt-6 text-[40px] font-bold leading-[1.02] tracking-[-0.045em] text-ink-900 text-balance sm:text-[56px] lg:text-[72px] lg:leading-[0.98]">
          Mark makes your LinkedIn posts, polls, and carousels.
        </h1>

        <p className="mx-auto mt-4 max-w-[560px] text-[16px] leading-[1.5] tracking-[-0.006em] text-ink-500 text-pretty sm:mt-6 sm:text-[19px]">
          Give Mark a topic. He drafts the post, poll, or carousel and schedules it to your profile
          or company page.
        </p>

        <div className="flex flex-col">
        <div className="mx-auto mt-6 flex w-full max-w-[400px] items-center sm:mt-8 justify-center gap-3 sm:max-w-none">
          <a
            href={appUrl}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[10px] bg-accent-strong px-[24px] text-[15px] font-semibold tracking-[-0.01em] text-on-accent-strong shadow-md transition-opacity hover:opacity-90 sm:flex-none"
          >
            Start free →
          </a>
          <a
            href="#what-mark-makes"
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-surface/60 px-[22px] text-[15px] font-semibold tracking-[-0.01em] text-ink-900 transition-colors hover:bg-surface-2 sm:flex-none"
          >
            See examples
          </a>
        </div>

        {/* Trust row: Product Hunt and the weekly release cadence */}
        <div className="order-last mt-8 flex flex-col items-center justify-center gap-1 sm:order-none sm:mt-7 sm:flex-row sm:gap-5">
          <ProductHuntBadge imgClassName="h-[44px] w-auto" />
          <span className="hidden h-6 w-px bg-line-strong sm:block" aria-hidden="true" />
          <a href="#status" className="inline-flex min-h-11 items-center gap-2.5 text-[14px] font-medium text-ink-700 transition-colors hover:text-ink-900">
            <StatusMark status="live" />
            New features ship every week
          </a>
        </div>

        {/* Product preview: the prompt, the work, and the output */}
        <div
          role="img"
          aria-label="Example: the prompt 'Turn my launch notes into a 6-slide carousel', Mark's progress (research done, writing six slides in the Broadside Design System, then rendering and scheduling), and the first slide of the document."
          className="mx-auto mt-6 grid w-full max-w-[960px] gap-3 sm:mt-14 lg:grid-cols-[1fr_280px] lg:grid-rows-[auto_1fr] lg:gap-x-4"
        >
          {/* Phones read prompt → output → progress; desktop puts the output in its own column. */}
          <div aria-hidden="true" className="lg:col-start-1 lg:row-start-1">
            <PromptBar />
          </div>
          <div aria-hidden="true" className="hidden lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
            <OutputCard />
          </div>
          <div aria-hidden="true" className="lg:col-start-1 lg:row-start-2">
            <ProgressCard />
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
