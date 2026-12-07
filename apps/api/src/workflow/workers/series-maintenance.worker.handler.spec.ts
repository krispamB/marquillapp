import { UnrecoverableError } from 'bullmq';
import { SERIES_MEMORY_SWEEP_JOB_NAME } from '../workflow.constants';
import { processSeriesMaintenanceJob } from './series-maintenance.worker.handler';

describe('processSeriesMaintenanceJob', () => {
  const makeDeps = (failed: number) => ({
    sweep: {
      sweep: jest
        .fn()
        .mockResolvedValue({ synced: 2, requeued: 1, abandoned: 0, failed }),
    },
    logger: { log: jest.fn() },
  });
  const job = { name: SERIES_MEMORY_SWEEP_JOB_NAME };

  it('should log what it repaired', async () => {
    const deps = makeDeps(0);
    await processSeriesMaintenanceJob(job, deps);
    expect(deps.logger.log).toHaveBeenCalledWith(
      'series.memory_sweep synced=2 requeued=1 abandoned=0 failed=0',
    );
  });

  it('should throw when an item failed, so BullMQ retries the sweep', async () => {
    await expect(processSeriesMaintenanceJob(job, makeDeps(1))).rejects.toThrow(
      '1 Memory Entry repair(s) failed',
    );
  });

  it('should refuse a job it does not know', async () => {
    const deps = makeDeps(0);
    await expect(
      processSeriesMaintenanceJob({ name: 'something-else' }, deps),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(deps.sweep.sweep).not.toHaveBeenCalled();
  });
});
