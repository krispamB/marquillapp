import { tierSeedsFor } from '.';
import { parseSeedEnvironment } from './temp-seed-tiers';

const TIER_SEEDS = tierSeedsFor('prod');

describe('TIER_SEEDS', () => {
  it('should seed the credit allowance ladder for every tier', () => {
    expect(
      Object.fromEntries(
        TIER_SEEDS.map(({ name, limits }) => [name, limits.credits]),
      ),
    ).toEqual({
      Free: 120,
      Starter: 2000,
      Creator: 10000,
      'Pro Writer': 30000,
    });
  });

  it('should seed the storage allowance in binary bytes for every tier', () => {
    expect(
      Object.fromEntries(
        TIER_SEEDS.map(({ name, limits }) => [name, limits.storage_bytes]),
      ),
    ).toEqual({
      Free: 50 * 1024 ** 2,
      Starter: 200 * 1024 ** 2,
      Creator: 500 * 1024 ** 2,
      'Pro Writer': 2 * 1024 ** 3,
    });
  });

  it('should keep connected-account and scheduling limits unchanged', () => {
    expect(
      Object.fromEntries(
        TIER_SEEDS.map(({ name, limits }) => [
          name,
          {
            connectedAccounts: limits.connected_accounts,
            scheduledPosts: limits.scheduled_posts,
          },
        ]),
      ),
    ).toEqual({
      Free: { connectedAccounts: 1, scheduledPosts: 1 },
      Starter: { connectedAccounts: 1, scheduledPosts: 5 },
      Creator: { connectedAccounts: 1, scheduledPosts: 15 },
      'Pro Writer': { connectedAccounts: 5, scheduledPosts: -1 },
    });
  });

  it('should advertise finite credit allowances and paid-only research', () => {
    const tiers = Object.fromEntries(
      TIER_SEEDS.map((tier) => [tier.name, tier]),
    );

    expect(tiers.Free.metadata.features).toContain(
      '120 shared AI credits/month',
    );
    expect(tiers.Free.metadata.features).not.toContain('AI research');
    expect(tiers.Starter.metadata.features).toEqual(
      expect.arrayContaining(['2,000 AI credits/month', 'AI research']),
    );
    expect(tiers.Creator.metadata.features).toEqual(
      expect.arrayContaining(['10,000 AI credits/month', 'AI research']),
    );
    expect(tiers['Pro Writer'].metadata.features).toEqual(
      expect.arrayContaining(['30,000 AI credits/month', 'AI research']),
    );
  });

  it.each([
    [
      'prod',
      {
        Free: undefined,
        Starter: 'pri_01kp1mjq33h66h0sgwjy1sshzb',
        Creator: 'pri_01kp1mgt8gmsnzb4cb9jndz34k',
        'Pro Writer': 'pri_01kp1mmw9b31vxjvhs69y1q4g3',
      },
    ],
    [
      'dev',
      {
        Free: undefined,
        Starter: 'pri_01kp5t48pfj2c4b0bkv1tg20wt',
        Creator: 'pri_01kp5t578gyj0s9w9nmm2ew3ya',
        'Pro Writer': 'pri_01kp5t5z26at9er86084ymva7q',
      },
    ],
  ] as const)(
    'should map each paid tier to its %s Paddle monthly price',
    (environment, expected) => {
      expect(
        Object.fromEntries(
          tierSeedsFor(environment).map(({ name, paddleMonthlyPriceId }) => [
            name,
            paddleMonthlyPriceId,
          ]),
        ),
      ).toEqual(expected);
    },
  );

  it('should seed the same limits in dev and prod', () => {
    const strip = (env: 'dev' | 'prod') =>
      tierSeedsFor(env).map((tier) => ({
        ...tier,
        paddleMonthlyPriceId: undefined,
      }));
    expect(strip('dev')).toEqual(strip('prod'));
  });
});

describe('parseSeedEnvironment', () => {
  it('should pick the environment from the flag', () => {
    expect(parseSeedEnvironment(['--dev'], undefined)).toBe('dev');
    expect(parseSeedEnvironment(['--prod'], undefined)).toBe('prod');
    expect(parseSeedEnvironment(['--dev'], 'sandbox')).toBe('dev');
    expect(parseSeedEnvironment(['--prod'], 'production')).toBe('prod');
  });

  it('should refuse no flag or both flags', () => {
    expect(() => parseSeedEnvironment([], undefined)).toThrow(
      'exactly one of --dev or --prod',
    );
    expect(() => parseSeedEnvironment(['--dev', '--prod'], undefined)).toThrow(
      'exactly one of --dev or --prod',
    );
  });

  it('should refuse a flag that disagrees with PADDLE_ENVIRONMENT', () => {
    expect(() => parseSeedEnvironment(['--prod'], 'sandbox')).toThrow(
      'PADDLE_ENVIRONMENT is "sandbox"',
    );
    expect(() => parseSeedEnvironment(['--dev'], 'production')).toThrow(
      'PADDLE_ENVIRONMENT is "production"',
    );
  });
});
