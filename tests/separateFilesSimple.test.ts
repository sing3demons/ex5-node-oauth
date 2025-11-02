import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import StructuredLogger, { LogDestination } from '../src/utils/structuredLogger.js';

describe('Separate Files Logging - Simple Tests', () => {
  const testDir = './test-logs-simple';

  beforeEach(async () => {
    // Create test directory
    if (!existsSync(testDir)) {
      await fs.mkdir(testDir, { recursive: true });
    }
  });

  afterEach(async () => {
    // Clean up test files
    try {
      if (existsSync(testDir)) {
        const files = await fs.readdir(testDir);
        for (const file of files) {
          await fs.unlink(path.join(testDir, file));
        }
        await fs.rmdir(testDir);
      }
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  it('should write logs to separate files correctly', async () => {
    const timestamp = Date.now();
    const detailFilePath = path.join(testDir, `detail-${timestamp}.log`);
    const summaryFilePath = path.join(testDir, `summary-${timestamp}.log`);

    const logger = new StructuredLogger('test-service', {}, {
      destination: LogDestination.file,
      separateFiles: true,
      detailFilePath,
      summaryFilePath,
      enableAsync: false,
      rotateSize: 10 * 1024 * 1024 // Large size to prevent rotation
    });

    // Write logs
    logger.info(
      { action: 'inbound', actionDescription: 'Test detail log' },
      { data: 'test data' }
    );

    logger.summary(200, 'success', 100);

    // Close logger
    logger.close();

    // Wait for file operations
    await new Promise(resolve => setTimeout(resolve, 300));

    // Verify files exist
    expect(existsSync(detailFilePath)).toBe(true);
    expect(existsSync(summaryFilePath)).toBe(true);

    // Verify content
    const detailContent = await fs.readFile(detailFilePath, 'utf-8');
    const summaryContent = await fs.readFile(summaryFilePath, 'utf-8');

    expect(detailContent).toContain('Test detail log');
    expect(detailContent).toContain('inbound');
    expect(detailContent).toContain('test data');

    expect(summaryContent).toContain('"status":200');
    expect(summaryContent).toContain('"result":"success"');
    expect(summaryContent).toContain('"durMs":100');
  });

  it('should validate configuration correctly', () => {
    // Should throw error if separateFiles is true but paths are missing
    expect(() => {
      new StructuredLogger('test-service', {}, {
        destination: LogDestination.file,
        separateFiles: true
      });
    }).toThrow('detailFilePath and summaryFilePath are required when separateFiles is true');

    // Should work with valid configuration
    const timestamp = Date.now();
    const detailFilePath = path.join(testDir, `detail-valid-${timestamp}.log`);
    const summaryFilePath = path.join(testDir, `summary-valid-${timestamp}.log`);

    const logger = new StructuredLogger('test-service', {}, {
      destination: LogDestination.file,
      separateFiles: true,
      detailFilePath,
      summaryFilePath
    });

    expect(logger).toBeDefined();
    logger.close();
  });

  it('should work with async logging', async () => {
    const timestamp = Date.now();
    const detailFilePath = path.join(testDir, `detail-async-${timestamp}.log`);
    const summaryFilePath = path.join(testDir, `summary-async-${timestamp}.log`);

    const logger = new StructuredLogger('test-service', {}, {
      destination: LogDestination.file,
      separateFiles: true,
      detailFilePath,
      summaryFilePath,
      enableAsync: true,
      bufferSize: 2,
      flushInterval: 100,
      rotateSize: 10 * 1024 * 1024
    });

    // Write logs that will trigger buffer flush
    logger.info({ action: 'inbound', actionDescription: 'Async Test 1' }, {});
    logger.info({ action: 'outbound', actionDescription: 'Async Test 2' }, {});
    logger.summary(200, 'success', 150);

    // Wait for async flush
    await new Promise(resolve => setTimeout(resolve, 400));

    logger.close();

    // Wait for close operations
    await new Promise(resolve => setTimeout(resolve, 200));

    // Files should exist and have content
    expect(existsSync(detailFilePath)).toBe(true);
    expect(existsSync(summaryFilePath)).toBe(true);

    const detailContent = await fs.readFile(detailFilePath, 'utf-8');
    const summaryContent = await fs.readFile(summaryFilePath, 'utf-8');

    expect(detailContent).toContain('Async Test 1');
    expect(detailContent).toContain('Async Test 2');
    expect(summaryContent).toContain('"status":200');
  });

  it('should handle high volume logging efficiently', async () => {
    const timestamp = Date.now();
    const detailFilePath = path.join(testDir, `detail-volume-${timestamp}.log`);
    const summaryFilePath = path.join(testDir, `summary-volume-${timestamp}.log`);

    const logger = new StructuredLogger('test-service', {}, {
      destination: LogDestination.file,
      separateFiles: true,
      detailFilePath,
      summaryFilePath,
      enableAsync: true,
      bufferSize: 50,
      rotateSize: 10 * 1024 * 1024
    });

    const startTime = Date.now();

    // Write many logs
    for (let i = 0; i < 500; i++) {
      logger.info(
        { action: 'inbound', actionDescription: `Test log ${i}` },
        { iteration: i }
      );
      
      if (i % 10 === 0) {
        // Ensure unique transactionId so summary is allowed once per transaction
        logger.setContext({ transactionId: `tx-vol-${i}` });
        logger.summary(200, 'success', 100 + i);
      }
    }

    logger.flush();
    logger.close();

    const duration = Date.now() - startTime;

    // Should complete within reasonable time
    expect(duration).toBeLessThan(2000);

    // Wait for all operations
    await new Promise(resolve => setTimeout(resolve, 500));

    // Files should exist
    expect(existsSync(detailFilePath)).toBe(true);
    expect(existsSync(summaryFilePath)).toBe(true);

    const detailContent = await fs.readFile(detailFilePath, 'utf-8');
    const summaryContent = await fs.readFile(summaryFilePath, 'utf-8');

    // Should have all logs
    const detailLines = detailContent.trim().split('\n');
    const summaryLines = summaryContent.trim().split('\n');

    expect(detailLines.length).toBe(500);
    expect(summaryLines.length).toBe(50); // Every 10th iteration
  });
});