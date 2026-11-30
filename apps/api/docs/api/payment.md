# Payment API

All payment routes are prefixed with `/api/v1/payment` and require an
authenticated Clerk session, except for Paddle webhook routes.

## Create an overlay checkout transaction

`POST /api/v1/payment/checkout`

Creates a Paddle transaction for an active tier price. The server derives the
user ID and name from the authenticated user; clients must not send identity
data.

Request:

```json
{
  "priceId": "pri_01gm81eqze2vmmvhpjg13bfeqg"
}
```

Response:

```json
{
  "transactionId": "txn_01h0j589qt1nee24210teqtz57",
  "tier": {
    "id": "6651f2c21f2db72ae60ac123",
    "name": "Pro"
  },
  "billingInterval": "monthly"
}
```

Open the Paddle overlay on the frontend using the returned transaction ID:

```ts
Paddle.Checkout.open({ transactionId: response.transactionId });
```

The server stores the authenticated user's ID and name as transaction custom
data so webhook processing can safely associate the resulting subscription with
the user.

## Get billing summary

`GET /api/v1/payment/subscription`

Returns the caller's current plan. Paid plans come from the subscription that
Paddle webhooks record; without an active paid subscription the default tier is
returned.

Response:

```json
{
  "tier": { "id": "6651f2c21f2db72ae60ac456", "name": "Pro", "isDefault": false },
  "billingInterval": "monthly",
  "nextRenewalDate": "2026-08-01T00:00:00.000Z",
  "subscriptionStatus": "active"
}
```

The subscription is written by the webhook, not by checkout, so it can appear a
few seconds after Paddle reports `checkout.completed`. After checkout, landing
redirects to `/billing?checkout=success`, and the web app polls this endpoint
until the purchased tier appears.

Subscribers also get these fields:

```json
{
  "cancelAtPeriodEnd": false,
  "pendingDowngrade": {
    "tier": { "id": "6651f2c21f2db72ae60ac123", "name": "Starter" },
    "effectiveAt": "2026-08-01T00:00:00.000Z"
  }
}
```

- `cancelAtPeriodEnd` is `true` once the subscription is set to end at
  `nextRenewalDate`. It is `false` on the default tier.
- `pendingDowngrade` is the cheaper plan the user chose and the renewal it
  starts at, or `null`. Until then the user keeps `tier`.

## Change plan

`POST /api/v1/payment/change-plan`

Moves a subscriber to another paid plan. Limited to 10 requests per minute.
Someone without a paid subscription uses checkout instead.

```json
{ "priceId": "pri_01gsz8x8sawmvhz1pv30nge1ke" }
```

- **Upgrade** (a plan with a higher monthly price): Paddle charges the
  difference for the rest of the billing period on the card on file, and the
  new plan applies at once. The billing date doesn't change, and a pending
  downgrade is cleared.
- **Downgrade** (a cheaper plan): nothing is charged or credited. The response's
  `pendingDowngrade` shows the plan and the renewal it starts at; until then the
  user keeps the current plan. Shortly before that renewal the worker switches
  the Paddle price, so the renewal bills the cheaper plan. Choosing another
  cheaper plan replaces the pending one.

Returns the billing summary (as `GET /payment/subscription`). Errors:

- `400`: `priceId` is not an active plan's monthly price.
- `409`: no paid subscription, the last payment failed (`past_due`), already on
  that plan, or a downgrade while the subscription is set to end.
- `422`: Paddle refused the upgrade, for example because the charge failed. The
  plan is unchanged.
- `503`: Paddle could not be reached. Try again.

## Keep the current plan

`DELETE /api/v1/payment/pending-downgrade`

Clears a pending downgrade and returns the billing summary. It is safe to call
when nothing is pending. Canceling the subscription also clears it.

## Checkout for subscribers

`POST /api/v1/payment/checkout` answers `409` when the user already has a paid
subscription, because a second checkout would start a second subscription.
Use `POST /payment/change-plan` instead.

## List invoices

`GET /api/v1/payment/invoices`

Returns the caller's 30 most recent Paddle transactions, newest first. Paddle is
the source of truth, so nothing is stored locally. Unfinished checkouts (`draft`
and `ready`) are left out. A caller with no Paddle customer gets an empty list.

Response:

```json
{
  "items": [
    {
      "id": "txn_01h8z9k2m4n6p8q0r1s2t3u4v5",
      "plan": "Pro",
      "amount": "2900",
      "subtotal": "2700",
      "tax": "200",
      "currency": "USD",
      "status": "completed",
      "date": "2026-10-01T00:00:00.000Z",
      "invoiceAvailable": true
    }
  ]
}
```

- `amount` is the grand total charged (Paddle's `details.totals.grand_total`),
  as a string in the currency's lowest unit, so `"2900"` USD is $29.00. JPY,
  KRW, VND, and CLP have no minor unit, so `"1200"` JPY is ¥1,200.
- `subtotal` is the price before discount and tax (`details.totals.subtotal`),
  in the same unit. Plan prices exclude tax.
- `tax` is the tax included in `amount` (`details.totals.grand_total_tax`), so
  "incl. tax" labels stay true when credit paid part of the charge. Without a
  discount or credit, `amount` is `subtotal + tax`; a discount or credit makes
  `amount` lower. `tax` is `"0"` where no tax applies.
- `amount`, `subtotal`, `tax`, and `plan` can be `null`.
- `status` is `billed`, `paid`, `completed`, `past_due`, or `canceled`.
- `503` means Paddle could not be reached or refused the request. It does not
  mean the caller has no invoices.

## Get an invoice PDF link

`GET /api/v1/payment/invoices/:transactionId/pdf`

Returns a link that downloads the invoice PDF. Request it when the user asks for
the file, because the link expires after an hour. Limited to 20 requests per
minute.

```json
{ "url": "https://..." }
```

Returns `404` when the transaction doesn't exist, belongs to another customer, or
has no invoice (`invoiceAvailable` is `false`). Returns `503` when Paddle could
not be reached or refused the request.

## Get dashboard usage

`GET /api/v1/payment/usage`

Returns plan limits and consumption for the caller's active billing cycle. It
also reports how many artifacts of each type were created during that same
`[billingCycle.start, billingCycle.end)` period. Artifact counts include every
created record, including failed generations and artifacts that were later
soft-deleted.

Response:

```json
{
  "statusCode": 200,
  "message": "Usage summary fetched successfully",
  "data": {
    "tier": { "id": "6651f2c21f2db72ae60ac123", "name": "Starter" },
    "billingCycle": {
      "start": "2026-07-01T00:00:00.000Z",
      "end": "2026-08-01T00:00:00.000Z",
      "source": "default"
    },
    "usage": {
      "connected_accounts": { "used": 1, "limit": 1, "remaining": 0 },
      "scheduled_posts": { "used": 2, "limit": 3, "remaining": 1 },
      "credits": { "used": 400, "limit": 2000, "remaining": 1600 }
    },
    "artifactsCreated": {
      "posts": 8,
      "polls": 2,
      "documents": 1
    }
  }
}
```

Artifact count keys are always present and use `0` when the cycle contains no
artifact of that type.

## Paddle webhooks

`POST /api/v1/payment/webhooks/paddle` is called by Paddle, not by the web app.
It needs no Clerk session; it verifies the `paddle-signature` header with
`PADDLE_WEBHOOK_SECRET` and ignores an event ID it has already processed in the
last 48 hours. A failed event answers with an error, so Paddle retries it.

| Event | What the API does |
| --- | --- |
| `subscription.created`, `.activated`, `.updated`, `.canceled`, `.paused`, `.resumed`, `.past_due` | Upserts the user's subscription (found through the transaction's `customData.userId`). Paddle may deliver events out of order, so an event about an older version of the subscription (by its `updated_at`) is ignored. It clears a pending downgrade once the new price is on the subscription, or once the subscription is canceled or set to cancel. |
| `transaction.completed` | Records the Paddle customer for the user. |
| `adjustment.created`, `adjustment.updated` | On an approved **full** refund of a subscription charge, cancels that subscription in Paddle effective immediately and marks it `canceled`, so the user drops to the default tier and is not charged again. |

Every other event type is acknowledged and ignored.

Refunds are issued in the Paddle dashboard (see the refund policy on the landing
site). Paddle sends an auto-approved refund only as `adjustment.created`, and a
refund it reviews first as `adjustment.updated` once approved, so both events are
handled. Pending, rejected, and partial refunds, credits, and chargebacks change
nothing. Adjustments carry no `customData`, so the subscription is matched by its
Paddle subscription ID; a refund for a one-off charge or an unknown subscription
is logged and acknowledged.

The Paddle notification destination must have `adjustment.created` and
`adjustment.updated` enabled, alongside the subscription and transaction events.
