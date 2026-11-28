"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard, Plus } from "lucide-react";
import InvoiceHistory, { type Invoice } from "./InvoiceHistory";
import RedesignShell from "./Shell";
import StorageMeter from "./StorageMeter";
import { API_BASE, jsonRequest, readApi } from "./api";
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
  const [error, setError] = useState<string | null>(null);
  const [checkoutConfirmation, setCheckoutConfirmation] = useState<"idle" | "confirming" | "timed-out">(
    checkoutCompleted ? "confirming" : "idle",
  );

  const loadBillingData = useCallback(() => (
    Promise.all([
      readApi<unknown>(`${API_BASE}/tiers/active`),
      readApi<unknown>(`${API_BASE}/payment/invoices`).catch(() => null),
      readApi<PaymentUsageResponse>(`${API_BASE}/payment/usage`).catch(() => null),
      fetchStorageSummary().catch(() => null),
    ])
      .then(([tierResponse, invoiceResponse, usageResponse, storageSummary]) => {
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

  // Prefer the uncached usage response; the server-provided plan can lag a
  // plan change by up to the cache lifetime.
  const planName = usage?.tier?.name ?? subscription?.name ?? user.tier?.name ?? "Free";
  const activeTier = useMemo(() => tiers.find((tier) => tier.name.toLowerCase() === planName.toLowerCase()), [planName, tiers]);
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
      window.location.href = checkoutUrl.toString();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start checkout.");
      setCheckoutTierId(null);
    }
  };

  return (
    <RedesignShell user={user} accounts={connectedAccounts} selectedAccountId={selectedAccountId} onSelectAccount={setSelectedAccountId} subscription={subscription} active="billing" title="Billing">
      <div className="mq-page-heading mq-page-heading-compact"><div><span className="mq-eyebrow">Plan, usage &amp; payment history</span><h1 className="mq-h1-dup">Billing</h1><p>Keep your plan and publishing capacity in view.</p></div></div>
      {error ? <div className="mq-alert mq-alert-error">{error}</div> : null}
      {isLoading ? <div className="mq-alert">Loading billing data…</div> : null}
      {checkoutConfirmation === "confirming" ? <div className="mq-alert">Payment received. Confirming your new plan…</div> : null}
      {checkoutConfirmation === "timed-out" ? <div className="mq-alert">Payment received. Your new plan is taking longer than usual to activate; refresh this page in a minute.</div> : null}

      <section className="mq-billing-top">
        <div className="mq-plan-card"><div className="mq-plan-card-header"><span className="mq-mono">Current plan</span><span className="mq-active-badge">Active</span></div><div className="mq-plan-name">{planName}<span>{activeTier?.monthlyPrice ? `$${activeTier.monthlyPrice} / mo` : ""}</span></div><p>{activeTier?.metadata?.description ?? "Your current Marquill plan and publishing limits."}</p><div className="mq-plan-actions"><a href="#change-plan" className="mq-light-button">Change plan</a><button type="button" className="mq-dark-outline-button" disabled title="Payment-management endpoint is not connected"><CreditCard size={14} /> Manage payment</button></div></div>
        <div className="mq-card mq-usage-card mq-billing-usage-card">
          <div className="mq-usage-heading">
            <span className="mq-title">Credit balance</span>
            <span className="mq-mono">{usage?.billingCycle?.end ? `resets ${new Date(usage.billingCycle.end).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "cycle unavailable"}</span>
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

        <section id="change-plan"><div className="mq-section-heading"><h2>Change plan</h2><span>Plans returned by Paddle</span></div><div className="mq-plan-grid">{tiers.length ? tiers.map((tier) => { const current = tier.name.toLowerCase() === planName.toLowerCase(); const isStartingCheckout = checkoutTierId === tier._id; const features = tier.metadata?.features ?? ["LinkedIn account", "AI drafting", "Post scheduling"]; return <div key={tier._id} className={`mq-card mq-tier-card ${current ? "is-current" : ""}`}><div className="mq-tier-heading"><h3>{tier.name}</h3>{current ? <span className="mq-current-badge">Current</span> : null}</div><div className="mq-tier-price">${tier.monthlyPrice}<small>/mo</small></div><p>{tier.metadata?.description ?? "Marquill essentials."}</p><ul>{features.slice(0, 4).map((feature) => <li key={feature}><Check size={14} />{feature}</li>)}</ul><button type="button" className={current ? "mq-disabled-button" : "mq-secondary-button"} disabled={current || checkoutTierId !== null} onClick={() => void handleCheckout(tier)}>{current ? "Current plan" : isStartingCheckout ? "Redirecting…" : "View plan"}</button></div>; }) : <div className="mq-card mq-empty">No plans available right now.</div>}</div></section>

      <InvoiceHistory invoices={invoices} loadFailed={invoicesFailed} onDownload={downloadInvoice} />
    </RedesignShell>
  );
}
