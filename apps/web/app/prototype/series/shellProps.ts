// PROTOTYPE (#302): stub workspace, so the real shell renders without sign-in.
import type { ConnectedAccount, PaymentUsageData, UserProfile } from "../../lib/types";

const user: UserProfile = { name: "Ada Martins", email: "ada@example.com" };
const accounts: ConnectedAccount[] = [
  { id: "c1", provider: "LINKEDIN", accountType: "PERSONAL", displayName: "Ada Martins", isActive: true, accessTokenExpiresAt: "2027-06-01T00:00:00Z" },
];
const initialUsage: PaymentUsageData = {
  tier: { id: "t2", name: "Starter" },
  billingCycle: { start: "2026-12-01", end: "2026-12-31", source: "subscription" },
  usage: { credits: { used: 640, limit: 2000, remaining: 1360 } },
  artifactsCreated: { posts: 9, polls: 1, documents: 2 },
};
/** Spread onto RedesignShell; each variant adds title, active and children. */
export const shellProps = {
  user, accounts, selectedAccountId: "c1", subscription: { name: "Starter" }, initialUsage, showAccountSelector: false,
};
