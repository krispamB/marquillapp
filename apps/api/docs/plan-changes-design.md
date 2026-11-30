# Plan changes and refunds

Decided 2026-11-30. This covers how a subscriber moves between paid plans, and the refund rules the public refund policy (`apps/landing/app/refund/page.tsx`) states. The client contract is in [`api/payment.md`](api/payment.md).

## Problem

`/billing` offered "Change plan" by opening a new Paddle checkout. With a recurring price, that creates a second Paddle subscription while the first keeps renewing. Marquill stores one `Subscription` per user, so the two subscriptions' webhooks overwrite each other and the user is billed twice. The landing FAQ promised prorated plan changes the code didn't have.

## Plan changes

- **Upgrade** (to a plan with a higher monthly price): Marquill replaces the subscription's single item with the new price using `proration_billing_mode: prorated_immediately`. Paddle charges the difference for the rest of the period right away; the billing date stays the same. If the charge fails, Paddle's default `on_payment_failure: prevent_change` leaves the subscription unchanged. The tier changes when `subscription.updated` arrives with the new price.
- **Downgrade**: Paddle can schedule only cancel, pause, and resume, not a price change, so Marquill schedules it. The subscription stores a pending tier and price. A worker job shortly before the renewal replaces the price with `proration_billing_mode: do_not_bill`, so the renewal bills the lower price and nothing is credited for the rest of the month. Until then the user keeps the higher plan. Paddle's own portal downgrades immediately and credits unused time, which would let a customer spend a large plan's credits and then claw back the money; that is why Marquill doesn't use it.
- **Undo**: the user can cancel a pending downgrade. Canceling the subscription, or upgrading, also clears it.
- **No second subscription**: checkout refuses to open a new subscription for a user who already has an active one; plan changes go through the change endpoint.
- If the downgrade job fails and the renewal bills the old price, that is a billing mistake and is refunded in full (below).

## Refunds

Refunds are requested by email and issued by hand in the Paddle dashboard.

- **Money-back guarantee**: a full refund within 14 days of the first charge of the customer's first paid subscription, if they have used less than 20% of their current plan's monthly AI credits. It covers every charge in those 14 days, upgrade proration included, and applies once per customer (account, Paddle customer email, or card). It applies to all customers from 2026-11-30; earlier subscribers are not grandfathered.
- **Billing mistakes** (a double charge, a charge after canceling, the wrong plan) are always refunded in full and don't use up the guarantee.
- Anything else is at Marquill's discretion.
- An approved full refund cancels the subscription immediately through the `adjustment.*` webhooks (see [`api/payment.md`](api/payment.md)).

A self-serve refund button is an idea for later, once refunds are frequent enough to be a chore by hand.
