import { describe, it, expect, vi } from 'vitest';
import StructuredLogger, { LogDestination } from '../src/utils/structuredLogger.js';

describe('Auto duration for summary', () => {
  it('should auto-calculate durMs when not provided', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const logger = new StructuredLogger('svc', { transactionId: 'tx-auto' }, { destination: LogDestination.console, enableAsync: false });

    logger.info({ action: 'inbound', actionDescription: 'start' }, {});

    await new Promise(r => setTimeout(r, 30));

    logger.summary(200, 'success'); // no durMs provided

    const lines = spy.mock.calls.map(c => c[0] as string);
    const last = lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(o => o && o.type === 'summary').pop();

    expect(last).toBeTruthy();
    expect(last!.durMs).toBeGreaterThanOrEqual(30);

    spy.mockRestore();
  });

  it('should reset timer when transactionId changes', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const logger = new StructuredLogger('svc', { transactionId: 'tx-a' }, { destination: LogDestination.console, enableAsync: false });

    logger.info({ action: 'inbound', actionDescription: 'a' }, {});
    await new Promise(r => setTimeout(r, 20));
    logger.summary(200, 'success');

    logger.setContext({ transactionId: 'tx-b' });
    await new Promise(r => setTimeout(r, 10));
    logger.summary(200, 'success');

    const summaries = spy.mock.calls
      .map(c => c[0] as string)
      .map(s => { try { return JSON.parse(s); } catch { return null; } })
      .filter(o => o && o.type === 'summary');

    expect(summaries.length).toBe(2);
    // both have durMs auto
    expect(summaries[0].durMs).toBeGreaterThanOrEqual(20);
    expect(summaries[1].durMs).toBeGreaterThanOrEqual(10);

    spy.mockRestore();
  });
});