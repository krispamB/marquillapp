'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CheckoutEventsData, Paddle } from '@paddle/paddle-js';
import Link from 'next/link';
import { normalizeAppUrl } from '@/config/urls';
import { formatMoney, loadPaddle } from '@/lib/paddle';

/** What the order summary shows, taken from Paddle's checkout events. */
type OrderSummary = {
  plan: string;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  credit: number;
  dueToday: number;
  /** Recurring charge, tax included, and its billing interval. */
  recurring: { total: number; interval: string; frequency: number } | null;
};

function toSummary(data: CheckoutEventsData): OrderSummary | null {
  const item = data.items?.[0];
  if (!item || !data.totals) return null;
  const { totals } = data;
  const credit = totals.credit ?? 0;
  const recurringTotal = data.recurring_totals?.total ?? item.recurring_totals?.total;
  return {
    plan: item.product?.name ?? item.price_name ?? 'Marquill plan',
    currency: data.currency_code,
    subtotal: totals.subtotal,
    discount: totals.discount ?? 0,
    tax: totals.tax,
    credit,
    dueToday: credit > 0 && totals.balance !== undefined ? totals.balance : totals.total,
    recurring:
      recurringTotal !== undefined && item.billing_cycle
        ? { total: recurringTotal, interval: item.billing_cycle.interval, frequency: item.billing_cycle.frequency }
        : null,
  };
}

function recurringLabel(recurring: NonNullable<OrderSummary['recurring']>, currency: string): string {
  const amount = formatMoney(recurring.total, currency);
  const period =
    recurring.frequency === 1 ? recurring.interval : `${recurring.frequency} ${recurring.interval}s`;
  return `Then ${amount} per ${period}, tax included`;
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${strong ? 'text-ink-900' : 'text-ink-700'}`}>
      <dt className={strong ? 'font-semibold' : undefined}>{label}</dt>
      <dd className={`tabular-nums ${strong ? 'text-[15px] font-semibold' : 'text-ink-700'}`}>{value}</dd>
    </div>
  );
}

function OrderSummaryCard({ summary }: { summary: OrderSummary }) {
  const money = (amount: number) => formatMoney(amount, summary.currency);
  return (
    <section aria-label="Order summary" className="mb-6 rounded-[16px] border border-line bg-canvas p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="ff-mono text-[12px] text-ink-400">_ order summary</span>
        <span className="text-[14px] font-semibold text-ink-900">{summary.plan}</span>
      </div>
      <dl className="mt-3 flex flex-col gap-1.5 text-[14px]">
        <SummaryRow label="Subtotal" value={money(summary.subtotal)} />
        {summary.discount > 0 && <SummaryRow label="Discount" value={`−${money(summary.discount)}`} />}
        <SummaryRow label="Tax" value={money(summary.tax)} />
        {summary.credit > 0 && <SummaryRow label="Credit" value={`−${money(summary.credit)}`} />}
        <div className="mt-1.5 border-t border-line pt-2.5">
          <SummaryRow label="Total due today" value={money(summary.dueToday)} strong />
        </div>
      </dl>
      {summary.recurring && (
        <p className="mt-2 text-[13px] text-ink-700">{recurringLabel(summary.recurring, summary.currency)}</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// CheckoutContent — reads query params, initialises Paddle, opens inline widget
// URL contract: /checkout?transactionId=txn_xxx
// ---------------------------------------------------------------------------
export default function CheckoutContent() {
  const params = useSearchParams();
  const transactionId = params.get('transactionId') ?? '';

  const [paddle, setPaddle] = useState<Paddle | undefined>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [summary, setSummary] = useState<OrderSummary | null>(null);

  // Step 1 — initialise Paddle SDK
  useEffect(() => {
    if (!transactionId) {
      setErrorMsg('No transaction provided. Please go back and choose a plan.');
      setStatus('error');
      return;
    }

    loadPaddle((event) => {
      if (event.name === 'checkout.completed') {
        const appUrl = normalizeAppUrl(process.env.NEXT_PUBLIC_APP_URL);
        if (appUrl === '#') {
          setErrorMsg('Checkout completed, but the billing page could not be opened.');
          setStatus('error');
          return;
        }
        // `checkout=success` tells the billing page to wait for the webhook
        // to record the new plan and then refresh its cached plan.
        const billingUrl = new URL('/billing', appUrl);
        billingUrl.searchParams.set('checkout', 'success');
        window.location.href = billingUrl.toString();
        return;
      }
      // Paddle requires an inline checkout to show the subtotal, tax, and total
      // due today. `checkout.loaded` has the first totals; `checkout.updated` and
      // the customer events carry new ones once Paddle knows the location.
      if (event.data?.totals && event.name !== 'checkout.closed') {
        const next = toSummary(event.data);
        if (next) setSummary(next);
      }
    })
      .then((p) => setPaddle(p))
      .catch(() => {
        setErrorMsg('Failed to load checkout. Please refresh and try again.');
        setStatus('error');
      });
  }, [transactionId]);

  // Step 2 — open inline checkout once SDK is ready
  useEffect(() => {
    if (!paddle || !transactionId) return;

    // Paddle's inline checkout is transparent, so its text theme must match
    // the surface underneath it. Otherwise light-theme text becomes nearly
    // invisible when Marquill is using its dark palette.
    const isDarkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
    const checkoutTheme = isDarkTheme ? 'dark' : 'light';
    const checkoutBackground = getComputedStyle(document.documentElement)
      .getPropertyValue('--surface')
      .trim();

    paddle.Checkout.open({
      transactionId,
      settings: {
        displayMode: 'inline',
        theme: checkoutTheme,
        frameTarget: 'paddle-checkout',  // matches className on container div below
        frameInitialHeight: 450,
        frameStyle:
          `width:100%;min-width:312px;background-color:${checkoutBackground};color-scheme:${checkoutTheme};border:none;`,
      },
    });

    setStatus('ready');
  }, [paddle, transactionId]);

  // ── Error state ────────────────────────────────────────────────────────────
  if (status === 'error') {
    return (
      <div className="flex flex-col items-center text-center py-8">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 max-w-sm w-full">
          <p className="text-sm font-semibold text-red-600 mb-2">Something went wrong</p>
          <p className="text-sm text-red-500 mb-6">{errorMsg}</p>
          <Link
            href="/#pricing"
            className="inline-flex min-h-11 items-center rounded-[10px] bg-ink-900 px-5 text-sm font-semibold text-surface transition-opacity hover:opacity-90"
          >
            ← Back to pricing
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Loading spinner — visible while Paddle iframe initialises */}
      {status === 'loading' && (
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-accent border-t-transparent" />
          <span className="ml-3 text-sm text-ink-500">Loading checkout…</span>
        </div>
      )}

      {/* Order summary — appears with Paddle's first totals and follows every update */}
      {summary && <OrderSummaryCard summary={summary} />}

      {/* Paddle inline checkout container — must exist in DOM before open() */}
      <div className="paddle-checkout w-full" />
    </>
  );
}
