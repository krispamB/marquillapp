"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Plus } from "lucide-react";
import InvoiceHistory, { type Invoice } from "./InvoiceHistory";
import RedesignShell from "./Shell";
import StorageMeter from "./StorageMeter";
import { API_BASE, jsonRequest, readApi } from "./api";
import { formatBillingDate, getPlanAction } from "./billingPlanChange";
import { fetchStorageSummary } from "./storageRequests";
import type { StorageSummary } from "./storageTypes";
import {
  CHECKOUT_POLL_INTERVAL_MS,
  CHECKOUT_POLL_TIMEOUT_MS,
  PENDING_CHECKOUT_TIER_KEY,
  isCheckoutConfirmed,
} from "./checkoutConfirmation";
import { revalidateSubscriptionCache } from "../lib/actions";
import type { BillingSummaryResponse, ConnectedAccount, PaymentUsageResponse, SubscriptionTier, Tier, UserProfile } from "../lib/types";

type CheckoutResponse = { transactionId?: string };

function unwrapList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (!value || typeof value !== "object") return [];
  const record = value as { data?: unknown; items?: unknown };
  if (Array.isArray(record.items)) return record.items as T[];
  if (Array.isArray(record.data)) return record.data as T[];
  return [];
}

export default function BillingRedesignClient({
  user,
  connectedAccounts,
  primaryAccountId,
  subscription,
  checkoutCompleted = false,
}: {
  user: UserProfile;
  connectedAccounts: ConnectedAccount[];
  primaryAccountId?: string;
  subscription?: SubscriptionTier | null;
  checkoutCompleted?: boolean;
}) {
  const router = useRouter();
  const [selectedAccountId, setSelectedAccountId] = useState(primaryAccountId ?? connectedAccounts[0]?.id);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoicesFailed, setInvoicesFailed] = useState(false);
  const [usage, setUsage] = useState<PaymentUsageResponse["data"] | null>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [checkoutTierId, setCheckoutTierId] = useState<string | null>(null);
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(null);
  const [confirmation, setConfirmation] = useState<{ tier: Tier; action: "upgrade" | "downgrade" } | null>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const [changingPlan, setChangingPlan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutConfirmation, setCheckoutConfirmation] = useState<"idle" | "confirming" | "timed-out">(
    checkoutCompleted ? "confirming" : "idle",
  );

  useEffect(() => {
    if (confirmation) confirmationRef.current?.focus();
  }, [confirmation]);

  const loadBillingData = useCallback(() => (
    Promise.all([
      readApi<unknown>(`${API_BASE}/tiers/active`),
      readApi<unknown>(`${API_BASE}/payment/invoices`).catch(() => null),
      readApi<PaymentUsageResponse>(`${API_BASE}/payment/usage`).catch(() => null),
      fetchStorageSummary().catch(() => null),
      readApi<BillingSummaryResponse>(`${API_BASE}/payment/subscription`).catch((reason) => {
        setError(reason instanceof Error ? reason.message : "Unable to load your plan.");
        return null;
      }),
    ])
      .then(([tierResponse, invoiceResponse, usageResponse, storageSummary, billingSummary]) => {
        setSummary(billingSummary);
        setTiers(unwrapList<Tier>(tierResponse));
        setInvoices(unwrapList<Invoice>(invoiceResponse));
        setInvoicesFailed(invoiceResponse === null);
        setUsage(usageResponse?.data ?? null);
        setStorage(storageSummary);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load billing data."))
      .finally(() => setIsLoading(false))
  ), []);

  useEffect(() => {
    void loadBillingData();
  }, [loadBillingData]);

  const downloadInvoice = useCallback(async (transactionId: string) => {
    const { url } = await readApi<{ url: string }>(`${API_BASE}/payment/invoices/${encodeURIComponent(transactionId)}/pdf`);
    window.location.assign(url);
  }, []);

  // Paddle redirects here as soon as checkout completes, but the subscription
  // is only recorded when its webhook reaches the backend. Poll until the
  // purchased plan shows up, then bust the server-side plan cache and re-render
  // so the plan card and the shell both show it.
  useEffect(() => {
    if (!checkoutCompleted) return;
    let cancelled = false;
    const pendingTierId = window.sessionStorage.getItem(PENDING_CHECKOUT_TIER_KEY);
    const deadline = Date.now() + CHECKOUT_POLL_TIMEOUT_MS;

    const poll = async () => {
      while (!cancelled && Date.now() < deadline) {
        const summary = await readApi<BillingSummaryResponse>(`${API_BASE}/payment/subscription`).catch(() => null);
        if (cancelled) return;
        if (isCheckoutConfirmed(summary, pendingTierId)) {
          window.sessionStorage.removeItem(PENDING_CHECKOUT_TIER_KEY);
          await revalidateSubscriptionCache();
          if (cancelled) return;
          await loadBillingData();
          setCheckoutConfirmation("idle");
          router.replace("/billing", { scroll: false });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, CHECKOUT_POLL_INTERVAL_MS));
      }
      // Keep `?checkout=success` so a manual refresh resumes confirmation.
      if (!cancelled) setCheckoutConfirmation("timed-out");
    };

    void poll();
    return () => {
      cancelled = true;
    };
  }, [checkoutCompleted, loadBillingData, router]);

  const planName = summary?.tier?.name ?? usage?.tier?.name ?? subscription?.name ?? user.tier?.name ?? "Free";
  const activeTier = useMemo(() => summary?.tier?.id
    ? tiers.find((tier) => tier._id === summary.tier?.id)
    : tiers.find((tier) => tier.name.toLowerCase() === planName.toLowerCase()), [planName, summary, tiers]);
  const pendingDowngrade = summary?.pendingDowngrade;
  const renewalDate = summary?.nextRenewalDate ? formatBillingDate(summary.nextRenewalDate) : null;
  const planBusy = changingPlan || checkoutTierId !== null || checkoutConfirmation === "confirming";
  const creditUsage = usage?.usage?.credits;
  const creditLimit = creditUsage?.limit ?? 0;
  const creditsRemaining = creditUsage?.remaining ?? 0;
  const creditsUsed = creditUsage?.used ?? 0;
  const creditPercent = creditLimit > 0 ? Math.min(100, Math.max(0, creditsRemaining / creditLimit * 100)) : 0;
  const artifactUsage = usage?.artifactsCreated
    ? [
        { label: "Posts", count: usage.artifactsCreated.posts },
        { label: "Carousels", count: usage.artifactsCreated.documents },
        { label: "Polls", count: usage.artifactsCreated.polls },
      ]
    : [];

  const handleCheckout = async (tier: Tier) => {
    if (!tier.paddleMonthlyPriceId) {
      setError("This plan is not available for purchase through Paddle right now.");
      return;
    }

    setCheckoutTierId(tier._id);
    setError(null);

    try {
      const response = await readApi<CheckoutResponse>(
        `${API_BASE}/payment/checkout`,
        jsonRequest({ priceId: tier.paddleMonthlyPriceId }, { method: "POST" }),
      );
      if (!response.transactionId) {
        throw new Error("The payment service did not return a transaction ID.");
      }

      window.sessionStorage.setItem(PENDING_CHECKOUT_TIER_KEY, tier._id);
      const landingUrl = process.env.NEXT_PUBLIC_LANDING ?? "http://localhost:3001";
      const checkoutUrl = new URL("/checkout", landingUrl);
      checkoutUrl.searchParams.set("transactionId", response.transactionId);
      window.location.assign(checkoutUrl.toString());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start checkout.");
      setCheckoutTierId(null);
    }
  };

  const updatePlan = async (tier?: Tier) => {
    if (planBusy || (tier && !tier.paddleMonthlyPriceId)) return;
    setChangingPlan(true);
    setConfirmation(null);
    setError(null);
    try {
      const updatedSummary = tier
        ? await readApi<BillingSummaryResponse>(
            `${API_BASE}/payment/change-plan`,
            jsonRequest({ priceId: tier.paddleMonthlyPriceId }, { method: "POST" }),
          )
        : await readApi<BillingSummaryResponse>(`${API_BASE}/payment/pending-downgrade`, { method: "DELETE" });
      setSummary(updatedSummary);
      void revalidateSubscriptionCache().catch(() => {});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update your plan.");
    } finally {
      setChangingPlan(false);
    }
  };

  return (
    <RedesignShell user={user} accounts={connectedAccounts} selectedAccountId={selectedAccountId} onSelectAccount={setSelectedAccountId} subscription={summary ? summary.tier : subscription} active="billing" title="Billing">
      <div className="mq-page-heading mq-page-heading-compact"><div><span className="mq-eyebrow">Plan, usage &amp; payment history</span><h1 className="mq-h1-dup">Billing</h1><p>Keep your plan and publishing capacity in view.</p></div></div>
      {error ? <div className="mq-alert mq-alert-error">{error}</div> : null}
      {isLoading ? <div className="mq-alert">Loading billing data…</div> : null}
      {checkoutConfirmation === "confirming" ? <div className="mq-alert">Payment received. Confirming your new plan…</div> : null}
      {checkoutConfirmation === "timed-out" ? <div className="mq-alert">Payment received. Your new plan is taking longer than usual to activate; refresh this page in a minute.</div> : null}

      <section className="mq-billing-top">
        <div className="mq-plan-card"><div className="mq-plan-card-header"><span className="mq-mono">Current plan</span><span className="mq-active-badge">Active</span></div><div className="mq-plan-name">{planName}<span>{activeTier?.monthlyPrice ? `$${activeTier.monthlyPrice} / mo + tax` : ""}</span></div><p>{activeTier?.metadata?.description ?? "Your current Marquill plan and publishing limits."}</p><div className="mq-plan-actions"><a href="#change-plan" className="mq-light-button">Change plan</a><button type="button" className="mq-dark-outline-button" disabled title="Payment-management endpoint is not connected"><CreditCard size={14} /> Manage payment</button></div></div>
        <div className="mq-card mq-usage-card mq-billing-usage-card">
          <div className="mq-usage-heading">
            <span className="mq-title">Credit balance</span>
            <span className="mq-mono">{usage?.billingCycle?.end ? `resets ${formatBillingDate(usage.billingCycle.end)}` : "cycle unavailable"}</span>
          </div>
          {creditUsage ? (
            <>
              <div className="mq-credit-balance">
                <strong>{creditsRemaining.toLocaleString()}</strong>
                <span>credits left of {creditLimit.toLocaleString()}</span>
                <button type="button" className="mq-add-credits-button" disabled title="Additional credit purchases are not available yet">
                  <Plus size={14} /> Add more credits
                </button>
              </div>
              <div
                className="mq-credit-balance-progress"
                role="progressbar"
                aria-label="Credits remaining"
                aria-valuemin={0}
                aria-valuemax={creditLimit}
                aria-valuenow={creditsRemaining}
              >
                <span style={{ width: `${creditPercent}%` }} />
              </div>
              <div className="mq-credit-breakdown">
                <strong>Where credits went this month <span>· {creditsUsed.toLocaleString()} used</span></strong>
                <div className="mq-credit-artifacts">
                  {artifactUsage.map((artifact) => (
                    <div className="mq-credit-artifact" key={artifact.label}>
                      <i aria-hidden="true" />
                      <span>{artifact.label} <small>· {artifact.count.toLocaleString()} generated</small></span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : <p className="mq-empty">No usage data found.</p>}

          {storage ? (
            <div className="mq-billing-storage-section">
              <StorageMeter
                usedBytes={storage.usedBytes}
                limitBytes={storage.limitBytes}
                overQuota={storage.overQuota}
                trashBytes={storage.trashBytes}
                legend={false}
                title="Storage"
                compact
              />
            </div>
          ) : null}
        </div>
      </section>

      {pendingDowngrade ? (
        <div className="mq-alert">
          <div role="status">Your plan switches to {pendingDowngrade.tier.name} on {formatBillingDate(pendingDowngrade.effectiveAt)}.</div>
          <div className="mq-plan-actions">
            <button type="button" className="mq-secondary-button" disabled={planBusy} onClick={() => void updatePlan()}>
              Keep {planName}
            </button>
          </div>
        </div>
      ) : null}

      <section id="change-plan">
        <div className="mq-section-heading"><h2>Change plan</h2></div>
        {summary?.cancelAtPeriodEnd && renewalDate ? (
          <div className="mq-alert" id="subscription-ending">Your subscription ends on {renewalDate}. Upgrades are still available.</div>
        ) : null}
        {confirmation ? (
          <div className="mq-alert" ref={confirmationRef} tabIndex={-1} aria-labelledby="plan-confirmation-text">
            <div id="plan-confirmation-text">
              {confirmation.action === "upgrade"
                ? `Upgrade to ${confirmation.tier.name}? You'll be charged the difference for the rest of this billing period, and your new plan starts now.`
                : `Switch to ${confirmation.tier.name} on ${renewalDate}? You'll keep ${planName} until then. There’s no refund for the rest of this billing period.`}
            </div>
            <div className="mq-plan-actions">
              <button type="button" className="mq-secondary-button" onClick={() => setConfirmation(null)}>Back</button>
              <button type="button" className="mq-secondary-button" disabled={planBusy} onClick={() => void updatePlan(confirmation.tier)}>
                {confirmation.action === "upgrade" ? "Confirm upgrade" : "Confirm downgrade"}
              </button>
            </div>
          </div>
        ) : null}
        <div className="mq-plan-grid">
          {tiers.length ? tiers.map((tier) => {
            const action = getPlanAction(summary, activeTier, tier);
            const current = action === "current";
            const ending = action === "downgrade" && summary?.cancelAtPeriodEnd;
            const features = tier.metadata?.features ?? ["LinkedIn account", "AI drafting", "Post scheduling"];
            const labels = {
              current: "Current plan",
              checkout: checkoutTierId === tier._id ? "Redirecting…" : "View plan",
              upgrade: "Upgrade",
              downgrade: "Downgrade",
              pending: "Scheduled",
              unavailable: "Unavailable",
            };
            return (
              <div key={tier._id} className={`mq-card mq-tier-card ${current ? "is-current" : ""}`}>
                <div className="mq-tier-heading">
                  <h3>{tier.name}</h3>
                  {current ? <span className="mq-current-badge">Current</span> : null}
                  {action === "pending" && pendingDowngrade ? (
                    <span className="mq-current-badge">Starts {formatBillingDate(pendingDowngrade.effectiveAt)}</span>
                  ) : null}
                </div>
                <div className="mq-tier-price">${tier.monthlyPrice}<small>/mo + tax</small></div>
                <p>{tier.metadata?.description ?? "Marquill essentials."}</p>
                <ul>{features.slice(0, 4).map((feature) => <li key={feature}><Check size={14} />{feature}</li>)}</ul>
                <button
                  type="button"
                  className={current ? "mq-disabled-button" : "mq-secondary-button"}
                  disabled={planBusy || confirmation !== null || current || action === "pending" || action === "unavailable" || Boolean(ending) || (action !== "checkout" && !tier.paddleMonthlyPriceId)}
                  aria-describedby={ending ? "subscription-ending" : undefined}
                  onClick={() => {
                    if (action === "checkout") void handleCheckout(tier);
                    if (action === "upgrade" || action === "downgrade") setConfirmation({ tier, action });
                  }}
                >
                  {labels[action]}
                </button>
              </div>
            );
          }) : <div className="mq-card mq-empty">No plans available right now.</div>}
        </div>
      </section>

      <InvoiceHistory invoices={invoices} loadFailed={invoicesFailed} onDownload={downloadInvoice} />
    </RedesignShell>
  );
}
