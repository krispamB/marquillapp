/**
 * TEMPORARY SCRIPT:
 * Seed/update billing tiers in MongoDB for Paddle setup.
 *
 * Pass exactly one of `--dev` (Paddle sandbox price IDs) or `--prod` (Paddle
 * production price IDs). When PADDLE_ENVIRONMENT is set, it must match the
 * flag, so sandbox prices never land in a production database or the reverse.
 *
 * Run:
 *   bun run seed:tiers:temp --dev
 *   bun run seed:tiers:temp --prod
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Tier, TierSchema } from '../database/schemas/tier.schema';
import {
  PADDLE_ENVIRONMENT_FOR,
  tierSeedsFor,
  type TierSeedEnvironment,
} from '.';

export function parseSeedEnvironment(
  argv: string[],
  paddleEnvironment: string | undefined,
): TierSeedEnvironment {
  const dev = argv.includes('--dev');
  const prod = argv.includes('--prod');
  if (dev === prod) {
    throw new Error('Pass exactly one of --dev or --prod.');
  }
  const environment: TierSeedEnvironment = dev ? 'dev' : 'prod';
  const expected = PADDLE_ENVIRONMENT_FOR[environment];
  if (paddleEnvironment && paddleEnvironment !== expected) {
    throw new Error(
      `--${environment} seeds Paddle ${expected} price IDs, but PADDLE_ENVIRONMENT is "${paddleEnvironment}".`,
    );
  }
  return environment;
}

async function run() {
  const environment = parseSeedEnvironment(
    process.argv.slice(2),
    process.env.PADDLE_ENVIRONMENT,
  );
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error('MONGO_URI is missing. Please set it in your environment.');
  }

  await mongoose.connect(mongoUri);
  const TierModel = mongoose.model<Tier>('Tier', TierSchema);

  console.log(
    `[tiers:temp-seed] Connected to MongoDB (${environment} price IDs)`,
  );

  try {
    // Ensure only the Free tier can be default by definition.
    const normalizedSeeds = tierSeedsFor(environment).map((tier) => ({
      ...tier,
      isDefault: tier.name === 'Free',
    }));

    const results: { name: string; id: string }[] = [];

    for (const tier of normalizedSeeds) {
      const result = await TierModel.findOneAndUpdate(
        { name: tier.name },
        tier,
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        },
      ).exec();

      results.push({ name: result.name, id: result._id.toString() });
    }

    await TierModel.updateMany(
      { name: { $ne: 'Free' } },
      { $set: { isDefault: false } },
    ).exec();

    console.log('[tiers:temp-seed] Upserted tiers:');
    for (const row of results) {
      console.log(` - ${row.name} (${row.id})`);
    }
    console.log('[tiers:temp-seed] Done');
  } finally {
    await mongoose.disconnect();
    console.log('[tiers:temp-seed] Disconnected');
  }
}

if (require.main === module) {
  run()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('[tiers:temp-seed] Failed:', error);
      process.exit(1);
    });
}
