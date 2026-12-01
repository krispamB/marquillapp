import { BetaBadge, Icon, StatusMark } from './data';
import DesignSystemPreview from './DesignSystemPreview';
import HeroVideo from './HeroVideo';
import ProductHuntBadge from './ProductHuntBadge';

const TILE =
  'animate-mq-float flex h-20 w-20 items-center justify-center rounded-[22px] border border-white/10 bg-[#101012] shadow-[0_18px_44px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] xl:h-24 xl:w-24 xl:rounded-[26px]';

/** Floating tiles: things Mark makes and where they go. Desktop only. */
function HeroTiles() {
  return (
    <div className="pointer-events-none absolute inset-0 z-0 mx-auto hidden max-w-[1320px] xl:block" aria-hidden="true">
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

      <div className="absolute left-16 top-[300px] rotate-[5deg] [@media(min-width:1024px)_and_(max-height:860px)]:top-[244px]">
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

      <div className="absolute right-16 top-[316px] -rotate-[7deg] [@media(min-width:1024px)_and_(max-height:860px)]:top-[256px]">
        <div className={`${TILE} relative text-ink-700`} style={{ animationDuration: '8.1s', animationDelay: '-5.6s' }}>
          <Icon paths={['M3 5h18v16H3z', 'M16 3v4', 'M8 3v4', 'M3 10h18']} size={40} />
          <span className="absolute right-[18px] top-[17px] h-3 w-3 rounded-full bg-accent ring-4 ring-[#101012] xl:right-[22px] xl:top-[21px]" />
        </div>
      </div>
    </div>
  );
}

export default function Hero({ appUrl }: { appUrl: string }) {
  // The [@media(...max-height:860px)] classes tighten the hero on short laptop screens
  // (1280×800, 1024×768), so more of the demo is above the fold.
  return (
    <section id="top" className="relative isolate overflow-hidden bg-canvas px-5 pb-14 pt-8 text-center sm:px-6 sm:pb-20 sm:pt-12 lg:px-8 lg:pb-28 lg:pt-14 [@media(min-width:1024px)_and_(max-height:860px)]:pt-7">
      <div className="mq-glow pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
      <div className="mq-grid pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />

      <HeroTiles />

      <div className="relative z-10 mx-auto max-w-[1040px]">
        <BetaBadge>Free plan, no card</BetaBadge>

        <h1 className="mx-auto mt-5 max-w-[960px] sm:mt-6 [@media(min-width:1024px)_and_(max-height:860px)]:mt-4 text-[40px] font-bold leading-[1.02] tracking-[-0.045em] text-ink-900 text-balance sm:text-[56px] lg:text-[72px] lg:leading-[0.98]">
          Mark makes your LinkedIn posts, polls, and carousels.
        </h1>

        <p className="mx-auto mt-4 max-w-[560px] text-[16px] leading-[1.5] tracking-[-0.006em] text-ink-500 text-pretty sm:mt-6 sm:text-[19px] [@media(min-width:1024px)_and_(max-height:860px)]:mt-4">
          Give Mark a topic. He drafts the post, poll, or carousel and schedules it to your profile
          or company page.
        </p>

        <div className="flex flex-col">
        <div className="mx-auto mt-6 flex w-full max-w-[400px] items-center sm:mt-8 justify-center gap-3 sm:max-w-none [@media(min-width:1024px)_and_(max-height:860px)]:mt-6">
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

        {/* Product demo */}
        <div className="mt-8 sm:mt-10 [@media(min-width:1024px)_and_(max-height:860px)]:mt-7">
          <HeroVideo />
        </div>
        {/* Trust row: Product Hunt and the weekly release cadence. After the demo in the markup too, so tab order matches what's on screen. */}
        <div className="mt-8 flex flex-col items-center justify-center gap-1 sm:mt-10 sm:flex-row sm:gap-5">
          <ProductHuntBadge imgClassName="h-[44px] w-auto" />
          <span className="hidden h-6 w-px bg-line-strong sm:block" aria-hidden="true" />
          <a href="#status" className="inline-flex min-h-11 items-center gap-2.5 text-[14px] font-medium text-ink-700 transition-colors hover:text-ink-900">
            <StatusMark status="live" />
            New features ship every week
          </a>
        </div>

        </div>
      </div>
    </section>
  );
}
