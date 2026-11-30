import type { ReactNode } from 'react';
import { liveBoard, nextBoard, publishedChangelog } from '@marquill/product';
import { PADDLE_PLAN_PRICE_IDS } from '@/config/paddle-prices';

export function Icon({ paths, size = 20 }: { paths: string[]; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** Tall blinking accent caret used in "talk to Mark" copy. */
export function MarkCursor() {
  return (
    <span
      className="animate-mq-blink ml-[3px] inline-block rounded-[1px] bg-accent"
      style={{ width: '0.5em', height: '1.05em', verticalAlign: '-0.18em' }}
      aria-hidden="true"
    />
  );
}

/** Small monospace "_ section" eyebrow used across sections. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return <span className="ff-mono text-[12.5px] text-ink-500">{children}</span>;
}

/** Shared section frame: one canvas, hairline divider, generous vertical rhythm. */
export const SECTION = 'perf-section border-t border-line bg-canvas px-5 py-16 sm:px-6 sm:py-24 lg:px-16 lg:py-[112px]';

/** Section heading (h2) scale. */
export const H2 = 'text-[32px] font-bold leading-[1.04] tracking-[-0.04em] text-ink-900 text-balance sm:text-[44px] lg:text-[52px] lg:leading-[1.02]';

/** Section intro paragraph under an h2. */
export const LEDE = 'text-[16px] leading-[1.55] text-ink-500 text-pretty sm:text-[18px]';

/* ------------------------------------------------------------
   Status language, used everywhere the page talks about the beta:
   - live:    solid accent dot inside a soft accent halo
   - next:    dashed hollow ring in the ink scale
   - shipped: small solid accent square (changelog entries)
   ------------------------------------------------------------ */
export type Status = 'live' | 'next' | 'shipped';

export function StatusMark({ status }: { status: Status }) {
  if (status === 'next') {
    return (
      <span
        className="inline-block h-[9px] w-[9px] flex-none rounded-full border-[1.5px] border-dashed border-ink-400"
        aria-hidden="true"
      />
    );
  }
  if (status === 'shipped') {
    return <span className="inline-block h-[7px] w-[7px] flex-none rounded-[2px] bg-accent" aria-hidden="true" />;
  }
  return (
    <span className="relative inline-flex h-[9px] w-[9px] flex-none" aria-hidden="true">
      <span className="animate-mq-pulse absolute inset-0 rounded-full bg-accent/40" />
      <span className="relative h-[9px] w-[9px] rounded-full bg-accent" />
    </span>
  );
}

/** The "Public beta" pill. Same accent treatment wherever it appears. */
export function BetaBadge({ children = 'Public beta' }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-accent-line bg-accent-soft py-1 pl-1 pr-3 text-[12.5px] font-medium text-ink-900">
      <span className="ff-mono rounded-full bg-accent px-2 py-[2px] text-[10.5px] font-medium uppercase tracking-[0.08em] text-on-accent">
        Beta
      </span>
      {children}
    </span>
  );
}

/* ------------------------------------------------------------
   Status board and changelog. Both come from the product ledger
   (packages/product); edit features there, not here.
   ------------------------------------------------------------ */
export type { BoardItem } from '@marquill/product';
export type Shipment = { date: string; isoDate: string; title: string; body: string };

/** "2026-11-06" → "Nov 6, 2026", in UTC so the static build doesn't shift the day. */
function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export const liveNow = liveBoard();
export const shippingNext = nextBoard();

export const changelog: Shipment[] = publishedChangelog(6).map((entry) => ({
  date: formatDay(entry.date),
  isoDate: entry.date,
  title: entry.title,
  body: entry.body,
}));

/* ------------------------------------------------------------
   Design Systems. Names and descriptions match the app's six
   app-owned Design Systems.
   ------------------------------------------------------------ */
export type DesignSystemId = 'afterglow' | 'broadside' | 'colophon' | 'margin' | 'overprint' | 'schematic';

export type DesignSystem = { id: DesignSystemId; name: string; mood: string; body: string };

export const designSystems: DesignSystem[] = [
  { id: 'afterglow', name: 'Afterglow', mood: 'Night-mode tech', body: 'A violet-to-tangerine glow on near-black, with glass panels.' },
  { id: 'broadside', name: 'Broadside', mood: 'Swiss poster', body: 'Condensed capitals, a cobalt slab, and red rules on newsprint.' },
  { id: 'colophon', name: 'Colophon', mood: 'Magazine feature', body: 'Hairline Didone serifs and a giant oxblood numeral on bone paper.' },
  { id: 'margin', name: 'Margin', mood: 'Quiet minimalism', body: 'One sans-serif and a page that is mostly empty.' },
  { id: 'overprint', name: 'Overprint', mood: 'Risograph zine', body: 'Fluoro pink and sunflower on cream, federal-blue ink, tilted stickers.' },
  { id: 'schematic', name: 'Schematic', mood: 'Engineering blueprint', body: 'A drafting grid on deep blue, mono annotations, numbered callouts.' },
];

/* ------------------------------------------------------------
   Plans. Must match apps/api/src/scripts/tier-seeds.ts.
   ------------------------------------------------------------ */
export type PlanLimits = {
  /** AI credits per month, as displayed. */
  credits: string;
  /** Free plan credits are shared across features. */
  sharedCredits?: boolean;
  research: boolean;
  accounts: number;
  /** Scheduled posts at a time; 'Unlimited' for no cap. */
  scheduled: number | 'Unlimited';
  storage: string;
};

export type Plan = {
  name: string;
  /** Monthly price before tax. Paddle adds tax at checkout. */
  price: string;
  period: string;
  /** Paddle price ID for the tax estimate; unset for Free or when the build has none. */
  paddlePriceId?: string;
  blurb: string;
  cta: string;
  popular: boolean;
  limits: PlanLimits;
  features: string[];
};

/** Label for the highlighted plan. There is no usage data in beta, so it is a recommendation, not a ranking. */
export const highlightLabel = 'Best for daily posting';

function featureList(l: PlanLimits): string[] {
  return [
    `${l.credits}${l.sharedCredits ? ' shared' : ''} AI credits/month`,
    ...(l.research ? ['Web research'] : []),
    `${l.accounts} connected account${l.accounts === 1 ? '' : 's'}`,
    l.scheduled === 'Unlimited' ? 'Unlimited scheduled posts' : `${l.scheduled} scheduled post${l.scheduled === 1 ? '' : 's'}`,
    `${l.storage} storage`,
  ];
}

const PLAN_DATA: Omit<Plan, 'features'>[] = [
  { name: 'Free', price: '$0', period: '', blurb: 'Try Mark on one account. No card needed.', cta: 'Start free', popular: false, limits: { credits: '120', sharedCredits: true, research: false, accounts: 1, scheduled: 1, storage: '50 MB' } },
  { name: 'Starter', price: '$9.99', period: '/mo', paddlePriceId: PADDLE_PLAN_PRICE_IDS.Starter, blurb: 'Adds research, for a post or two a week.', cta: 'Get started', popular: false, limits: { credits: '2,000', research: true, accounts: 1, scheduled: 5, storage: '200 MB' } },
  { name: 'Creator', price: '$19.99', period: '/mo', paddlePriceId: PADDLE_PLAN_PRICE_IDS.Creator, blurb: 'Enough credits to post most days.', cta: 'Get started', popular: true, limits: { credits: '10,000', research: true, accounts: 1, scheduled: 15, storage: '500 MB' } },
  { name: 'Pro Writer', price: '$29.99', period: '/mo', paddlePriceId: PADDLE_PLAN_PRICE_IDS['Pro Writer'], blurb: 'Five accounts, for ghostwriters with clients.', cta: 'Get started', popular: false, limits: { credits: '30,000', research: true, accounts: 5, scheduled: 'Unlimited', storage: '2 GB' } },
];

/** Plans. Prices exclude tax. Prices and limits must match apps/api/src/scripts/tier-seeds.ts. */
export const plans: Plan[] = PLAN_DATA.map((p) => ({ ...p, features: featureList(p.limits) }));

export type Faq = { q: string; a: string };

export const faqs: Faq[] = [
  { q: 'What does public beta mean for me?', a: 'Everything on the Live now board works in the app today. Features under Shipping next are not in the app yet. You will see new features land and, now and then, a rough edge. When you hit one, tell us.' },
  { q: 'How do I report a problem or ask for a feature?', a: 'Email hello@marquill.com. Tell us what you asked Mark for and what came back.' },
  { q: 'Do prices include tax?', a: 'No. Prices are before sales tax or VAT. Paddle, our payment provider, adds the tax for your location at checkout, and shows it before you pay.' },
  { q: 'Can I change plans later?', a: 'Yes. An upgrade starts right away, and you pay the difference for the rest of the month. A downgrade starts at your next renewal, so you keep your current plan until then.' },
  { q: 'What happens to my documents if I move to a smaller plan?', a: 'Nothing is deleted. Storage holds your documents and their versions. If you are over the new plan\'s storage, you can still open, download, publish, and delete everything, but you can\'t make new documents until you free up space or upgrade.' },
  { q: 'Do you offer refunds?', a: 'Yes. Your first subscription comes with a 14-day money-back guarantee, as long as you have used less than 20% of your plan\'s monthly AI credits. It applies once per customer. We always refund billing mistakes. Email hello@marquill.com.' },
];
