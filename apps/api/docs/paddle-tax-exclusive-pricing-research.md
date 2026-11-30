# Tax-exclusive pricing on Paddle

Status: research, 2026-11-30. Nothing is implemented yet.

**Goal.** Plan prices are tax-inclusive today, so Paddle's tax (about 7.5% for current customers) comes out of the listed price. We want the listed price to be the net price, with tax shown and charged on top: subtotal + tax = total.

## 1. How Paddle decides inclusive or exclusive

Each price has a `tax_mode` ([Update a price](https://developer.paddle.com/api-reference/prices/update-price/)):

| `tax_mode` | Meaning |
| --- | --- |
| `account_setting` (default) | Use the account's `default_tax_mode` |
| `external` | Exclusive: tax is added on top |
| `internal` | Inclusive: tax is taken out of the price |
| `location` | Inclusive or exclusive, depending on the customer's country |

The account default is `default_tax_mode`, which is `exclusive`, `inclusive` or `location`. It is read and set with `GET`/`PATCH /settings/tax` ([Get](https://developer.paddle.com/api-reference/settings/get-tax-settings/), [Update](https://developer.paddle.com/api-reference/settings/update-tax-settings/)), or in the dashboard under Checkout settings. It applies only to prices whose `tax_mode` is `account_setting`.

- **`tax_mode` can be changed on an existing price.** `PATCH /prices/{id}` accepts it, so we keep the same price IDs and the tier seeds and Mongo `Tier` documents need no change.
- **Changing the account default changes every price on `account_setting` at once.** Setting `external` on just our three plan prices is the narrower change.

## 2. Where Paddle gives the breakdown

| Surface | Fields |
| --- | --- |
| Checkout (Paddle.js `checkout.*` events) | `data.totals.{subtotal, discount, tax, total, credit, balance}` and `data.recurring_totals`. `total` is subtotal + tax ([event schema](https://developer.paddle.com/paddle-js/events/checkout-customer-updated/)) |
| Price preview (`POST /pricing-preview`, `Paddle.PricePreview()`) | Per-item `totals` and `formatted_totals`. Tax is calculated only when location is known: an IP address, an address, or a customer/address ID. Paddle.js now detects the visitor's IP itself ([pricing preview](https://developer.paddle.com/api-reference/pricing-preview/preview-prices/), [auto-localization](https://developer.paddle.com/changelog/2025/automatic-localization-pricing-pages/)) |
| Transactions | `details.totals.{subtotal, tax, total, grand_total}` (the Node SDK uses camelCase) |
| Subscription previews | `recurring_transaction_details.totals` and `tax_rates_used[]` ([preview update](https://developer.paddle.com/api-reference/subscriptions/preview-subscription-update/)) |
| Invoice PDF | Paddle builds it and already lists subtotal, tax and total separately. No change needed |

Before Paddle knows where the customer is, the honest thing to show is the net price with "+ tax". Never compute a flat 7.5%: the rate depends on the country, and a business with a valid VAT ID pays 0%.

## 3. Existing subscribers

- Subscription items reference the price, and a renewal bills from that price. Whether a renewal picks up a `tax_mode` changed after the subscription started is **not stated in Paddle's docs. Test it in sandbox first**: start a subscription on an inclusive price, switch the price to `external`, then preview the next renewal with `GET /subscriptions/{id}/preview-update` or by checking `next_transaction`.
- If old subscribers must stay inclusive, the alternative is to leave the current prices alone, create new `external` prices, re-seed the tiers with the new IDs, and keep the old IDs mapped to tiers. `resolveTierAndIntervalByPriceId` (`apps/api/src/payment/payment.service.ts:413`) matches only the IDs in the current tier, so a webhook for an old ID would fail with "Unable to map Paddle price ID to tier" (`payment.service.ts:394`). This path needs an alias list in the tier.
- **Plan changes (merged in #285).** Plans change in place, charging prorated upgrades immediately and applying downgrades at renewal. Prorations use the target price, so after the switch an upgrade charges net + tax on the prorated amount. Refunds work from transaction totals and are not affected. Plan-change previews on that branch should show `tax` from the preview.

## 4. Where the code assumes one tax-inclusive amount

The api never computes tax. Paddle does, so the core of this change is Paddle configuration plus labels and a breakdown in the UI.

| Place | What it does today | Change |
| --- | --- | --- |
| `apps/api/src/scripts/tier-seeds.ts:87,112,137` | `monthlyPrice` 9.99 / 19.99 / 29.99, used for display only | Set to the net price chosen (see the open decisions) |
| `apps/api/src/payment/payment.service.ts:229` | Invoice `amount` = `grandTotal` | Also return `subtotal` and `tax` from `details.totals` |
| `apps/api/docs/api/payment.md:69-95` | Invoice has one `amount` | Document `subtotal` and `tax` |
| `apps/web/app/redesign/InvoiceHistory.tsx:6-10,76` | Shows one amount | Show the total, with a "incl. $X tax" line |
| `apps/web/app/redesign/BillingClient.tsx:176,231` | `$X / mo` | `$X / mo + tax` |
| `apps/landing/components/landing/data.tsx:168-171` | `'$9.99'` and the like, `/mo` | Net price, `/mo + tax`. Plan prices must match the seeds |
| `apps/landing/app/checkout/CheckoutContent.tsx:70-81` | Inline checkout with **no order summary** next to the frame | Paddle requires inline checkouts to show the subtotal, tax and total due today ([inline checkout](https://developer.paddle.com/build/checkout/build-branded-inline-checkout/)). Add an `eventCallback` that renders `data.totals` |
| `apps/landing/components/landing/data.tsx` FAQ | No mention of tax | Optional: "Prices exclude sales tax/VAT, which is added at checkout based on your location." |
| `packages/product/src/features.ts:354` | Billing entry | Note the change, and draft a changelog entry |

The first gap is worth fixing whatever happens with tax mode: once tax is added on top, a checkout that doesn't show it is a compliance problem.

## 5. Plan

**In the Paddle dashboard (owner, sandbox first, then production):**
1. Check the account's `default_tax_mode`, which is probably `inclusive`.
2. Set `tax_mode: external` on the three monthly plan prices. If you also lower the net price, change `unit_price` in the same edit.
3. In sandbox, confirm that new checkout totals add tax on top, and confirm what an existing subscription's next renewal does (section 3).

**api:** Update the seed `monthlyPrice` values if they change. Add `subtotal` and `tax` to the invoice items, update `payment.md`, and extend `payment.service.spec.ts`. No webhook change is needed while the price IDs stay the same.

**web:** Add "+ tax" labels on the plan cards and the current plan, and the tax line in invoice history. Update the `InvoiceHistory` type and test.

**landing:** Plan price copy with "/mo + tax", a checkout order summary from `checkout.*` events, and an optional FAQ line.

**ledger:** Update the billing entry and draft the changelog. It goes `live` only after the production Paddle switch and deploy.

## Open decisions

1. **Net price.** Keep $9.99 / $19.99 / $29.99 as net, so customers pay about 7.5% more? Or lower the net to roughly $9.29 / $18.60 / $27.90, so totals stay the same where the rate is 7.5%?
2. **Existing subscribers.** Let the switch apply to them, if sandbox shows renewals follow the price, with notice? Or keep them inclusive using new price IDs and a tier alias list?
3. **Show estimated tax before checkout** with `Paddle.PricePreview` on the pricing page, or just "+ tax"?
