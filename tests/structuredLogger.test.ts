import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import StructuredLogger, { MaskingType, LogDestination } from '../src/utils/structuredLogger.js';
import fs from 'fs';
import path from 'path';

describe('StructuredLogger', () => {
  let logger: StructuredLogger;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;

  // Helper function to get parsed log data
  const getLogData = (callIndex: number = 0) => {
    const logOutput = consoleLogSpy.mock.calls[callIndex][0] as string;
    return JSON.parse(logOutput);
  };

  beforeEach(() => {
    logger = new StructuredLogger('test-service');
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Constructor', () => {
    it('should create logger with default service name', () => {
      const defaultLogger = new StructuredLogger();
      defaultLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"service":"oauth2-oidc-server"')
      );
    });

    it('should create logger with custom service name', () => {
      const customLogger = new StructuredLogger('custom-service');
      customLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"service":"custom-service"')
      );
    });

    it('should create logger with initial context', () => {
      const contextLogger = new StructuredLogger('test-service', {
        transactionId: 'tx-123',
        sessionId: 'session-456'
      });
      
      contextLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"transactionId":"tx-123"')
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"sessionId":"session-456"')
      );
    });
  });

  describe('update() method', () => {
    it('should update context fields and return this for chaining', () => {
      const result = logger.update('transactionId', 'tx-456');
      
      expect(result).toBe(logger);
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"transactionId":"tx-456"')
      );
    });

    it('should update dependency metadata fields', () => {
      logger
        .update('dependency', 'users')
        .update('responseTime', 150)
        .update('resultCode', '20000')
        .info({ action: 'db.request', actionDescription: 'find user' }, {});
      
      const logData = getLogData();
      
      expect(logData.dependency).toBe('users');
      expect(logData.responseTime).toBe(150);
      expect(logData.resultCode).toBe('20000');
    });

    it('should handle custom context fields', () => {
      logger.update('customField', 'custom-value');
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logData = getLogData();
      expect(logData.customField).toBe('custom-value');
    });
  });

  describe('setContext() method', () => {
    it('should set context and return this for chaining', () => {
      const result = logger.setContext({
        transactionId: 'tx-789',
        sessionId: 'session-101'
      });
      
      expect(result).toBe(logger);
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logData = getLogData();
      
      expect(logData.transactionId).toBe('tx-789');
      expect(logData.sessionId).toBe('session-101');
    });

    it('should merge with existing context', () => {
      logger.setContext({ transactionId: 'tx-123' });
      logger.setContext({ sessionId: 'session-456' });
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logData = getLogData();
      
      expect(logData.transactionId).toBe('tx-123');
      expect(logData.sessionId).toBe('session-456');
    });
  });

  describe('setDependencyMetadata() method', () => {
    it('should set dependency metadata and return this for chaining', () => {
      const result = logger.setDependencyMetadata({
        dependency: 'redis',
        responseTime: 25,
        resultCode: '20000'
      });
      
      expect(result).toBe(logger);
      
      logger.info({ action: 'db.response', actionDescription: 'cache hit' }, {});
      
      const logData = getLogData();
      
      expect(logData.dependency).toBe('redis');
      expect(logData.responseTime).toBe(25);
      expect(logData.resultCode).toBe('20000');
    });

    it('should clear dependency metadata after log', () => {
      logger.setDependencyMetadata({ dependency: 'temp' });
      logger.info({ action: 'db.request', actionDescription: 'first' }, {});
      logger.info({ action: 'db.request', actionDescription: 'second' }, {});
      
      const firstLog = getLogData(0);
      const secondLog = getLogData(1);
      
      expect(firstLog.dependency).toBe('temp');
      expect(secondLog.dependency).toBeUndefined();
    });
  });

  describe('Log level methods', () => {
    const testAction = { action: 'inbound' as const, actionDescription: 'test request' };
    const testData = { userId: '123', email: 'test@example.com' };

    it('should log info level', () => {
      const result = logger.info(testAction, testData);
      
      expect(result).toBe(logger);
      
      const logData = getLogData();
      
      expect(logData.level).toBe('info');
      expect(logData.type).toBe('detail');
      expect(logData.action).toBe('inbound');
      expect(logData.actionDescription).toBe('test request');
      expect(logData.message).toBe(JSON.stringify(testData));
    });

    it('should log debug level', () => {
      logger.debug(testAction, testData);
      
      const logData = getLogData();
      expect(logData.level).toBe('debug');
    });

    it('should log warn level', () => {
      logger.warn(testAction, testData);
      
      const logData = getLogData();
      expect(logData.level).toBe('warn');
    });

    it('should log error level', () => {
      logger.error(testAction, testData);
      
      const logData = getLogData();
      expect(logData.level).toBe('error');
    });

    it('should include subAction when provided', () => {
      logger.info({
        action: 'inbound',
        actionDescription: 'OAuth request',
        subAction: 'token-exchange'
      }, testData);
      
      const logData = getLogData();
      expect(logData.subAction).toBe('token-exchange');
    });

    it('should set empty subAction when not provided', () => {
      logger.info(testAction, testData);
      
      const logData = getLogData();
      expect(logData.subAction).toBe('');
    });
  });

  describe('summary() method', () => {
    it('should log summary with success result', () => {
      const result = logger.summary(200, 'success', 150);
      
      expect(result).toBe(logger);
      
      const logData = getLogData();
      
      expect(logData.level).toBe('info');
      expect(logData.type).toBe('summary');
      expect(logData.status).toBe(200);
      expect(logData.result).toBe('success');
      expect(logData.durMs).toBe(150);
      expect(logData.message).toBeUndefined();
    });

    it('should log summary with error result', () => {
      logger.summary(500, 'error', 75, 'Internal server error');
      
      const logData = getLogData();
      
      expect(logData.level).toBe('warn');
      expect(logData.result).toBe('error');
      expect(logData.reason).toBe('Internal server error');
    });

    it('should log summary without optional fields', () => {
      logger.summary('COMPLETED', 'success');
      
      const logData = getLogData();
      
      expect(logData.status).toBe('COMPLETED');
      expect(logData.durMs).toBeUndefined();
      expect(logData.reason).toBeUndefined();
    });
  });

  describe('Masking functionality', () => {
    const sensitiveData = {
      password: 'secret123',
      email: 'john.doe@example.com',
      fullName: 'John Doe',
      phone: '1234567890',
      users: [
        { username: 'user1', password: 'pass1' },
        { username: 'user2', password: 'pass2' }
      ]
    };

    it('should apply full masking', () => {
      const maskingRules = [
        { field: 'password', type: MaskingType.full }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.password).toBe('[REDACTED]');
      expect(message.email).toBe('john.doe@example.com'); // unchanged
    });

    it('should apply partial masking', () => {
      const maskingRules = [
        { field: 'phone', type: MaskingType.partial }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.phone).toBe('1***0');
    });

    it('should apply lastname masking', () => {
      const maskingRules = [
        { field: 'fullName', type: MaskingType.lastname }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.fullName).toBe('John D**');
    });

    it('should apply email masking', () => {
      const maskingRules = [
        { field: 'email', type: MaskingType.email }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.email).toBe('j***e@example.com');
    });

    it('should apply none masking (no change)', () => {
      const maskingRules = [
        { field: 'password', type: MaskingType.none }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.password).toBe('secret123');
    });

    it('should apply array masking with wildcard', () => {
      const maskingRules = [
        { field: 'users.*.password', type: MaskingType.full, isArray: true }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.users[0].password).toBe('[REDACTED]');
      expect(message.users[1].password).toBe('[REDACTED]');
      expect(message.users[0].username).toBe('user1'); // unchanged
      expect(message.users[1].username).toBe('user2'); // unchanged
    });

    it('should apply multiple masking rules', () => {
      const maskingRules = [
        { field: 'password', type: MaskingType.full },
        { field: 'email', type: MaskingType.email },
        { field: 'users.*.password', type: MaskingType.partial, isArray: true }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.password).toBe('[REDACTED]');
      expect(message.email).toBe('j***e@example.com');
      expect(message.users[0].password).toBe('p***1');
      expect(message.users[1].password).toBe('p***2');
    });

    it('should handle non-existent fields gracefully', () => {
      const maskingRules = [
        { field: 'nonExistentField', type: MaskingType.full },
        { field: 'nested.field.that.does.not.exist', type: MaskingType.partial }
      ];
      
      expect(() => {
        logger.info({ action: 'inbound', actionDescription: 'test' }, sensitiveData, maskingRules);
      }).not.toThrow();
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      // Original data should remain unchanged
      expect(message.password).toBe('secret123');
    });

    it('should handle array masking with non-existent path before wildcard', () => {
      const data = { someField: 'test' };
      const maskingRules = [
        { field: 'nonExistent.*.password', type: MaskingType.full, isArray: true }
      ];
      
      expect(() => {
        logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      }).not.toThrow();
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      expect(message.someField).toBe('test');
    });

    it('should handle array masking with direct array elements (primitive values)', () => {
      const data = { numbers: [1, 2, 3] };
      const maskingRules = [
        { field: 'numbers.*', type: MaskingType.full, isArray: true }
      ];
      
      expect(() => {
        logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      }).not.toThrow();
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      // Primitive array elements should remain unchanged (continue case)
      expect(message.numbers).toEqual([1, 2, 3]);
    });

    it('should handle non-array field with array masking rule', () => {
      const data = { notAnArray: 'test' };
      const maskingRules = [
        { field: 'notAnArray.*.field', type: MaskingType.full, isArray: true }
      ];
      
      expect(() => {
        logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      }).not.toThrow();
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      expect(message.notAnArray).toBe('test');
    });

    it('should handle deeply nested masking paths that do not exist', () => {
      const data = { 
        level1: { 
          level2: { 
            existing: 'value' 
          } 
        } 
      };
      const maskingRules = [
        { field: 'level1.nonExistent.field', type: MaskingType.full }
      ];
      
      expect(() => {
        logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      }).not.toThrow();
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      expect(message.level1.level2.existing).toBe('value');
    });
  });

  describe('Edge cases for masking', () => {
    it('should handle empty string masking', () => {
      const data = { empty: '' };
      const maskingRules = [
        { field: 'empty', type: MaskingType.partial }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.empty).toBe('');
    });

    it('should handle short strings in partial masking', () => {
      const data = { short: 'ab' };
      const maskingRules = [
        { field: 'short', type: MaskingType.partial }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.short).toBe('****');
    });

    it('should handle single name in lastname masking', () => {
      const data = { name: 'John' };
      const maskingRules = [
        { field: 'name', type: MaskingType.lastname }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.name).toBe('J***');
    });

    it('should handle invalid email format', () => {
      const data = { invalidEmail: 'not-an-email' };
      const maskingRules = [
        { field: 'invalidEmail', type: MaskingType.email }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.invalidEmail).toBe('[INVALID_EMAIL]');
    });

    it('should handle short email local part', () => {
      const data = { shortEmail: 'ab@example.com' };
      const maskingRules = [
        { field: 'shortEmail', type: MaskingType.email }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data, maskingRules);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.shortEmail).toBe('***@example.com');
    });
  });

  describe('Deep cloning and mutation protection', () => {
    it('should not mutate original data when masking', () => {
      const originalData = {
        password: 'secret123',
        user: { email: 'test@example.com' }
      };
      
      const maskingRules = [
        { field: 'password', type: MaskingType.full }
      ];
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, originalData, maskingRules);
      
      // Original data should remain unchanged
      expect(originalData.password).toBe('secret123');
      expect(originalData.user.email).toBe('test@example.com');
    });

    it('should handle Date objects in deep clone', () => {
      const now = new Date();
      const data = {
        timestamp: now,
        user: 'test'
      };
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.timestamp).toBe(now.toISOString());
    });

    it('should handle null and undefined values', () => {
      const data = {
        nullValue: null,
        undefinedValue: undefined,
        zeroValue: 0,
        falseValue: false
      };
      
      logger.info({ action: 'inbound', actionDescription: 'test' }, data);
      
      const logData = getLogData();
      const message = JSON.parse(logData.message);
      
      expect(message.nullValue).toBeNull();
      expect(message.undefinedValue).toBeUndefined();
      expect(message.zeroValue).toBe(0);
      expect(message.falseValue).toBe(false);
    });
  });

  describe('Log output format', () => {
    it('should output valid JSON', () => {
      logger.info({ action: 'inbound', actionDescription: 'test' }, { data: 'test' });
      
      const logOutput = consoleLogSpy.mock.calls[0][0] as string;
      
      expect(() => JSON.parse(logOutput)).not.toThrow();
    });

    it('should include timestamp in ISO format', () => {
      const beforeLog = new Date();
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      const afterLog = new Date();
      
      const logData = getLogData();
      const logTimestamp = new Date(logData.timestamp);
      
      expect(logTimestamp.getTime()).toBeGreaterThanOrEqual(beforeLog.getTime());
      expect(logTimestamp.getTime()).toBeLessThanOrEqual(afterLog.getTime());
    });

    it('should remove undefined fields from output', () => {
      // Create logger without context
      const cleanLogger = new StructuredLogger('test');
      cleanLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logOutput = consoleLogSpy.mock.calls[0][0] as string;
      
      expect(logOutput).not.toContain('transactionId');
      expect(logOutput).not.toContain('sessionId');
      expect(logOutput).not.toContain('recordName');
    });
  });

  describe('Method chaining', () => {
    it('should support full method chaining', () => {
      const result = logger
        .setContext({ transactionId: 'tx-chain' })
        .update('sessionId', 'session-chain')
        .setDependencyMetadata({ dependency: 'db', responseTime: 100 })
        .info({ action: 'db.request', actionDescription: 'chained request' }, { query: 'SELECT * FROM users' });
      
      expect(result).toBe(logger);
      
      const logData = getLogData();
      
      expect(logData.transactionId).toBe('tx-chain');
      expect(logData.sessionId).toBe('session-chain');
      expect(logData.dependency).toBe('db');
      expect(logData.responseTime).toBe(100);
    });

    it('should support chaining with summary', () => {
      const result = logger
        .setContext({ transactionId: 'tx-summary' })
        .summary(200, 'success', 250);
      
      expect(result).toBe(logger);
      
      const logData = getLogData();
      expect(logData.transactionId).toBe('tx-summary');
      expect(logData.result).toBe('success');
    });
  });

  describe('Service name override', () => {
    it('should allow service override in context', () => {
      logger.setContext({ service: 'override-service' });
      logger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logData = getLogData();
      expect(logData.service).toBe('override-service');
    });

    it('should prefer context service over constructor service', () => {
      const testLogger = new StructuredLogger('constructor-service');
      testLogger.setContext({ service: 'context-service' });
      testLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      const logData = getLogData();
      expect(logData.service).toBe('context-service');
    });
  });

  describe('Configuration and destinations', () => {
    const testLogPath = path.join(process.cwd(), 'test-logs', 'test.log');
    
    beforeEach(() => {
      // Clean up test log directory
      const logDir = path.dirname(testLogPath);
      if (fs.existsSync(logDir)) {
        fs.rmSync(logDir, { recursive: true, force: true });
      }
    });

    afterEach(() => {
      // Clean up test log directory
      const logDir = path.dirname(testLogPath);
      if (fs.existsSync(logDir)) {
        fs.rmSync(logDir, { recursive: true, force: true });
      }
    });

    it('should use console destination by default', () => {
      const defaultLogger = new StructuredLogger();
      defaultLogger.info({ action: 'inbound', actionDescription: 'test' }, {});
      
      expect(consoleLogSpy).toHaveBeenCalled();
    });

    it('should write to file when configured', async () => {
      const fileLogger = new StructuredLogger('test-service', {}, {
        destination: LogDestination.file,
        filePath: testLogPath,
        enableAsync: false
      });

      fileLogger.info({ action: 'inbound', actionDescription: 'test' }, { test: 'data' });
      fileLogger.close();

      // Wait a bit for file operations
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(fs.existsSync(testLogPath)).toBe(true);
      const logContent = fs.readFileSync(testLogPath, 'utf-8');
      expect(logContent).toContain('"action":"inbound"');
      expect(logContent).toContain('{\\"test\\":\\"data\\"}');
    });

    it('should write to both console and file when configured', async () => {
      const bothLogger = new StructuredLogger('test-service', {}, {
        destination: LogDestination.both,
        filePath: testLogPath,
        enableAsync: false
      });

      bothLogger.info({ action: 'inbound', actionDescription: 'test' }, { test: 'data' });
      bothLogger.close();

      // Wait a bit for file operations
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(consoleLogSpy).toHaveBeenCalled();
      expect(fs.existsSync(testLogPath)).toBe(true);
      const logContent = fs.readFileSync(testLogPath, 'utf-8');
      expect(logContent).toContain('"action":"inbound"');
    });

    it('should handle async file writing with buffer', async () => {
      const asyncLogger = new StructuredLogger('test-service', {}, {
        destination: LogDestination.file,
        filePath: testLogPath,
        enableAsync: true,
        bufferSize: 2,
        flushInterval: 100
      });

      // Write multiple logs to trigger buffer flush
      asyncLogger.info({ action: 'inbound', actionDescription: 'test1' }, { test: 'data1' });
      asyncLogger.info({ action: 'inbound', actionDescription: 'test2' }, { test: 'data2' });
      asyncLogger.info({ action: 'inbound', actionDescription: 'test3' }, { test: 'data3' });

      // Wait for buffer flush
      await new Promise(resolve => setTimeout(resolve, 200));
      asyncLogger.close();

      expect(fs.existsSync(testLogPath)).toBe(true);
      const logContent = fs.readFileSync(testLogPath, 'utf-8');
      expect(logContent).toContain('{\\"test\\":\\"data1\\"}');
      expect(logContent).toContain('{\\"test\\":\\"data2\\"}');
    });

    it('should manually flush buffer when requested', async () => {
      const flushLogger = new StructuredLogger('test-service', {}, {
        destination: LogDestination.file,
        filePath: testLogPath,
        enableAsync: true,
        bufferSize: 100 // Large buffer so it won't auto-flush
      });

      flushLogger.info({ action: 'inbound', actionDescription: 'test' }, { test: 'data' });
      
      // File shouldn't exist yet (buffered)
      expect(fs.existsSync(testLogPath)).toBe(false);

      // Manual flush
      flushLogger.flush();
      
      // Wait a bit for file operations
      await new Promise(resolve => setTimeout(resolve, 100));
      flushLogger.close();

      expect(fs.existsSync(testLogPath)).toBe(true);
      const logContent = fs.readFileSync(testLogPath, 'utf-8');
      expect(logContent).toContain('{\\"test\\":\\"data\\"}');
    });

    it('should handle logger close properly', () => {
      const closeLogger = new StructuredLogger('test-service', {}, {
        destination: LogDestination.console,
        enableAsync: true,
        flushInterval: 1000
      });

      expect(() => closeLogger.close()).not.toThrow();
    });
  });
});