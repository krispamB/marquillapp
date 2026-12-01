import { Feature } from '../database/schemas/tier.schema';

export type TierSeed = {
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  paddleMonthlyPriceId?: string;
  paddleYearlyPriceId?: string;
  isDefault: boolean;
  isActive: boolean;
  // Keep the old API's unlimited sentinel until it is out of the rollback window.
  limits: Record<Feature, number> & { scheduled_posts: -1 };
  metadata: {
    features: string[];
  };
};

export type TierSeedEnvironment = 'dev' | 'prod';

type PaidTierName = 'Starter' | 'Creator' | 'Pro Writer';

/**
 * Paddle monthly price IDs per environment. `dev` is the Paddle sandbox
 * account (PADDLE_ENVIRONMENT=sandbox); `prod` is the live account
 * (PADDLE_ENVIRONMENT=production). Price IDs are not shared between them.
 */
export const PADDLE_MONTHLY_PRICE_IDS: Record<
  TierSeedEnvironment,
  Record<PaidTierName, string>
> = {
  dev: {
    Starter: 'pri_01kp5t48pfj2c4b0bkv1tg20wt',
    Creator: 'pri_01kp5t578gyj0s9w9nmm2ew3ya',
    'Pro Writer': 'pri_01kp5t5z26at9er86084ymva7q',
  },
  prod: {
    Starter: 'pri_01kp1mjq33h66h0sgwjy1sshzb',
    Creator: 'pri_01kp1mgt8gmsnzb4cb9jndz34k',
    'Pro Writer': 'pri_01kp1mmw9b31vxjvhs69y1q4g3',
  },
};

/** The Paddle environment each seed environment's price IDs belong to. */
export const PADDLE_ENVIRONMENT_FOR: Record<TierSeedEnvironment, string> = {
  dev: 'sandbox',
  prod: 'production',
};

/** The tier seeds, with the Paddle price IDs for `environment`. */
export function tierSeedsFor(environment: TierSeedEnvironment): TierSeed[] {
  const priceIds = PADDLE_MONTHLY_PRICE_IDS[environment];
  return TIER_SEEDS.map((tier) =>
    tier.name in priceIds
      ? { ...tier, paddleMonthlyPriceId: priceIds[tier.name as PaidTierName] }
      : { ...tier },
  );
}

/** Tier definitions without Paddle price IDs; use `tierSeedsFor`. */
const TIER_SEEDS: TierSeed[] = [
  {
    name: 'Free',
    monthlyPrice: 0,
    yearlyPrice: 0,
    paddleMonthlyPriceId: undefined,
    paddleYearlyPriceId: undefined,
    isDefault: true,
    isActive: true,
    limits: {
      credits: 120,
      research: 0,
      connected_accounts: 1,
      scheduled_posts: -1,
      // Binary units: 50 MB, 200 MB, 500 MB, 2 GB (docs/storage-quotas.md).
      storage_bytes: 52_428_800,
    },
    metadata: {
      features: [
        '120 shared AI credits/month',
        '1 connected account',
        'Unlimited scheduled posts',
        '50 MB storage',
      ],
    },
  },
  {
    name: 'Starter',
    monthlyPrice: 9.99,
    yearlyPrice: 0,
    paddleMonthlyPriceId: undefined,
    paddleYearlyPriceId: undefined,
    isDefault: false,
    isActive: true,
    limits: {
      credits: 2000,
      research: 1,
      connected_accounts: 1,
      scheduled_posts: -1,
      storage_bytes: 209_715_200,
    },
    metadata: {
      features: [
        '2,000 AI credits/month',
        'AI research',
        '1 connected account',
        'Unlimited scheduled posts',
        '200 MB storage',
      ],
    },
  },
  {
    name: 'Creator',
    monthlyPrice: 19.99,
    yearlyPrice: 0,
    paddleMonthlyPriceId: undefined,
    paddleYearlyPriceId: undefined,
    isDefault: false,
    isActive: true,
    limits: {
      credits: 10000,
      research: 1,
      connected_accounts: 1,
      scheduled_posts: -1,
      storage_bytes: 524_288_000,
    },
    metadata: {
      features: [
        '10,000 AI credits/month',
        'AI research',
        '1 connected account',
        'Unlimited scheduled posts',
        '500 MB storage',
      ],
    },
  },
  {
    name: 'Pro Writer',
    monthlyPrice: 29.99,
    yearlyPrice: 0,
    paddleMonthlyPriceId: undefined,
    paddleYearlyPriceId: undefined,
    isDefault: false,
    isActive: true,
    limits: {
      credits: 30000,
      research: 1,
      connected_accounts: 5,
      scheduled_posts: -1,
      storage_bytes: 2_147_483_648,
    },
    metadata: {
      features: [
        '30,000 AI credits/month',
        'AI research',
        '5 connected accounts',
        'Unlimited scheduled posts',
        '2 GB storage',
      ],
    },
  },
];
