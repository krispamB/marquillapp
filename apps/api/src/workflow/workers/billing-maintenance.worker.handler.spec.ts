import { UnrecoverableError } from 'bullmq';
import { processBillingMaintenanceJob } from './billing-maintenance.worker.handler';
import { APPLY_PENDING_DOWNGRADES_JOB_NAME } from '../workflow.constants';

describe('processBillingMaintenanceJob', () => {
  const makeDeps = (result: { applied: number; failed: number }) => ({
    payments: { applyDueDowngrades: jest.fn().mockResolvedValue(result) },
    logger: { log: jest.fn() },
  });

  it('should apply due downgrades and log the counts when the job is the downgrade pass', async () => {
    const deps = makeDeps({ applied: 2, failed: 0 });

    await processBillingMaintenanceJob(
      { name: APPLY_PENDING_DOWNGRADES_JOB_NAME },
      deps,
    );

    expect(deps.payments.applyDueDowngrades).toHaveBeenCalledTimes(1);
    expect(deps.logger.log).toHaveBeenCalledWith(
      'billing.pending_downgrades applied=2 failed=0',
    );
  });

  it('should throw when a downgrade could not be applied', async () => {
    const deps = makeDeps({ applied: 1, failed: 1 });

    await expect(
      processBillingMaintenanceJob(
        { name: APPLY_PENDING_DOWNGRADES_JOB_NAME },
        deps,
      ),
    ).rejects.toThrow('1 pending downgrade(s) could not be applied');
  });

  it('should refuse a job it does not know', async () => {
    const deps = makeDeps({ applied: 0, failed: 0 });

    await expect(
      processBillingMaintenanceJob({ name: 'something-else' }, deps),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(deps.payments.applyDueDowngrades).not.toHaveBeenCalled();
  });
});
