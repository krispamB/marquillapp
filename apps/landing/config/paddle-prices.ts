/**
 * Paddle monthly price IDs for the paid plans, used for the tax estimate on the
 * pricing cards. They must match `PADDLE_MONTHLY_PRICE_IDS` in
 * apps/api/src/scripts/tier-seeds.ts for the Paddle environment of this build.
 * Each variable is read literally so Next.js inlines it at build time.
 */
export const PADDLE_PLAN_PRICE_IDS = {
  Starter: process.env.NEXT_PUBLIC_PADDLE_PRICE_STARTER || undefined,
  Creator: process.env.NEXT_PUBLIC_PADDLE_PRICE_CREATOR || undefined,
  'Pro Writer': process.env.NEXT_PUBLIC_PADDLE_PRICE_PRO_WRITER || undefined,
} as const;

export function configuredPlanPriceIds(): string[] {
  return Object.values(PADDLE_PLAN_PRICE_IDS).filter((id): id is string => Boolean(id));
}
