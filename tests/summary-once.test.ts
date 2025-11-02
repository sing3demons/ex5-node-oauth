import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import StructuredLogger, { LogDestination } from '../src/utils/structuredLogger.js';

describe('Summary once and flush convenience APIs', () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
  });

  it('should only emit one summary per transaction when using summary()', () => {
    const logger = new StructuredLogger('svc', { transactionId: 'tx1' }, { destination: LogDestination.console, enableAsync: false });

    logger.summary(200, 'success', 100);
    logger.summary(201, 'success', 120); // should be ignored

    const summaryLogs = consoleSpy.mock.calls
      .map(args => args[0] as string)
      .map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(obj => obj && obj.type === 'summary' && obj.transactionId === 'tx1');

    expect(summaryLogs.length).toBe(1);
    expect(summaryLogs[0].status).toBe(200);
  });

  it('should allow summary again when transactionId changes', () => {
    const logger = new StructuredLogger('svc', { transactionId: 'tx1' }, { destination: LogDestination.console, enableAsync: false });

    logger.summary(200, 'success', 50);

    logger.setContext({ transactionId: 'tx2' });
    logger.summary(500, 'error', 70, 'boom');

    const summaryLogs = consoleSpy.mock.calls
      .map(args => args[0] as string)
      .map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(obj => obj && obj.type === 'summary');

    expect(summaryLogs.length).toBe(2);
    const statuses = summaryLogs.map(s => s.status);
    expect(statuses).toContain(200);
    expect(statuses).toContain(500);
  });

  it('flush(dur) should emit success summary then cleanup', () => {
    const logger = new StructuredLogger('svc', { transactionId: 'tx3' }, { destination: LogDestination.console, enableAsync: false });

    logger.info({ action: 'inbound', actionDescription: 'req' }, {});

    // Use new convenience API
    logger.flush(123);

    // Second flush with summary should be ignored
    logger.flush(200);

    const lines = consoleSpy.mock.calls.map(c => c[0] as string);
    const summaryLogs = lines.map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(o => o && o.type === 'summary' && o.transactionId === 'tx3');

    expect(summaryLogs.length).toBe(1);
    expect(summaryLogs[0].result).toBe('success');
    expect(summaryLogs[0].durMs).toBe(123);
  });

  it('flushError(reason, status, dur) should emit error summary once', () => {
    const logger = new StructuredLogger('svc', { transactionId: 'tx4' }, { destination: LogDestination.console, enableAsync: false });

    logger.flushError('invalid', 400, 33);

    // Duplicate calls ignored
    logger.flushError('ignored', 500, 44);

    const summaryLogs = consoleSpy.mock.calls
      .map(args => args[0] as string)
      .map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(obj => obj && obj.type === 'summary' && obj.transactionId === 'tx4');

    expect(summaryLogs.length).toBe(1);
    expect(summaryLogs[0].result).toBe('error');
    expect(summaryLogs[0].status).toBe(400);
    expect(summaryLogs[0].reason).toBe('invalid');
    expect(summaryLogs[0].durMs).toBe(33);
  });
});