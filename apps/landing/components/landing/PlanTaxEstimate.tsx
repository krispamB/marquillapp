'use client';

import { useEffect, useState } from 'react';
import { configuredPlanPriceIds } from '@/config/paddle-prices';
import { loadPaddle, paddleConfigured } from '@/lib/paddle';

/** Paddle's preview per price ID: the subtotal it taxed and the tax, formatted (for example "$0.75"). */
type TaxEstimate = { currencyCode: string; subtotal: string; tax: string };
type TaxEstimates = Map<string, TaxEstimate>;

let estimatesPromise: Promise<TaxEstimates> | null = null;

/**
 * One Paddle price preview for every paid plan, shared by all cards on the page.
 * Paddle.js detects the visitor's location from their IP address. We never compute
 * tax ourselves: when Paddle gives no usable figure, the plan gets no estimate.
 */
function loadEstimates(): Promise<TaxEstimates> {
  if (estimatesPromise) return estimatesPromise;

  const priceIds = configuredPlanPriceIds();
  if (!paddleConfigured() || priceIds.length === 0) {
    return Promise.resolve(new Map());
  }

  estimatesPromise = loadPaddle()
    .then(async (paddle) => {
      const estimates: TaxEstimates = new Map();
      if (!paddle) return estimates;

      const preview = await paddle.PricePreview({
        items: priceIds.map((priceId) => ({ priceId, quantity: 1 })),
      });
      for (const line of preview.data.details.lineItems) {
        const { totals, formattedTotals, price } = line;
        // Keep an estimate only when Paddle adds tax on top of this price and tax
        // is above zero. Before the prices exclude tax, this falls back to "+ tax".
        // The card checks the subtotal against the price it displays.
        const taxAddedOnTop = price.taxMode === 'external' && Number(totals.tax) > 0;
        if (taxAddedOnTop) {
          estimates.set(price.id, {
            currencyCode: preview.data.currencyCode,
            subtotal: totals.subtotal,
            tax: formattedTotals.tax,
          });
        }
      }
      return estimates;
    })
    .catch(() => {
      estimatesPromise = null;
      return new Map();
    });

  return estimatesPromise;
}

/** "$9.99" as USD cents ("999"), the unit Paddle reports totals in. */
function usdCents(listedPrice: string): string | null {
  const match = /^\$(\d+)(?:\.(\d{2}))?$/.exec(listedPrice);
  return match ? String(Number(match[1]) * 100 + Number(match[2] ?? 0)) : null;
}

/**
 * The line under a paid plan's price: "+ $0.75 est. tax" for the visitor's
 * location, or "+ tax" while loading, without Paddle, or when Paddle can't say.
 * The estimate shows only when Paddle taxed exactly the USD price on the card,
 * so a misconfigured price ID or a localized price never pairs the wrong figures.
 */
export default function PlanTaxEstimate({
  priceId,
  listedPrice,
  className,
}: {
  priceId?: string;
  listedPrice: string;
  className?: string;
}) {
  const [estimate, setEstimate] = useState<string | null>(null);

  useEffect(() => {
    if (!priceId) return;
    let active = true;
    void loadEstimates().then((estimates) => {
      if (!active) return;
      const found = estimates.get(priceId);
      const matchesCard =
        found !== undefined &&
        found.currencyCode === 'USD' &&
        found.subtotal === usdCents(listedPrice);
      setEstimate(matchesCard ? found.tax : null);
    });
    return () => {
      active = false;
    };
  }, [priceId, listedPrice]);

  return (
    <span className={className}>
      {estimate ? `+ ${estimate} est. tax` : '+ tax'}
    </span>
  );
}
