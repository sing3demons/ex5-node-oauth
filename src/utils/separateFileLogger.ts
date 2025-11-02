import StructuredLogger, { LogDestination } from './structuredLogger.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Create logger with separate files for detail and summary logs
 */
export const createSeparateFileLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.file,
    separateFiles: true,
    detailFilePath: join(__dirname, '../../logs/oauth-detail.log'),
    summaryFilePath: join(__dirname, '../../logs/oauth-summary.log'),
    enableAsync: true,
    bufferSize: 100,
    flushInterval: 5000,
    rotateSize: 50 * 1024 * 1024, // 50MB
    maxFiles: 10
  });
};

/**
 * Create logger with separate files for production monitoring
 */
export const createProductionSeparateLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.file,
    separateFiles: true,
    detailFilePath: join(__dirname, '../../logs/production/detail.log'),
    summaryFilePath: join(__dirname, '../../logs/production/summary.log'),
    enableAsync: true,
    bufferSize: 500,
    flushInterval: 3000,
    rotateSize: 100 * 1024 * 1024, // 100MB
    maxFiles: 20
  });
};

/**
 * Create logger with separate files and console output
 */
export const createStagingSeparateLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.both,
    separateFiles: true,
    detailFilePath: join(__dirname, '../../logs/staging/detail.log'),
    summaryFilePath: join(__dirname, '../../logs/staging/summary.log'),
    enableAsync: true,
    bufferSize: 100,
    flushInterval: 5000,
    rotateSize: 20 * 1024 * 1024, // 20MB
    maxFiles: 5
  });
};

/**
 * Create logger with separate files for audit and performance analysis
 */
export const createAuditLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.file,
    separateFiles: true,
    detailFilePath: join(__dirname, '../../logs/audit/requests.log'),
    summaryFilePath: join(__dirname, '../../logs/audit/performance.log'),
    enableAsync: true,
    bufferSize: 200,
    flushInterval: 2000, // More frequent flush for audit logs
    rotateSize: 50 * 1024 * 1024,
    maxFiles: 30 // Keep more audit files
  });
};

/**
 * Example usage with separate file logging
 */
export function demonstrateSeparateFileLogging() {
  console.log('Demonstrating separate file logging...');
  
  const logger = createSeparateFileLogger('demo-service');
  
  // Set context
  logger.setContext({
    transactionId: 'tx-separate-demo',
    sessionId: 'session-123'
  });

  // Generate detail logs
  for (let i = 0; i < 10; i++) {
    logger.info(
      {
        action: 'inbound',
        actionDescription: `Detail log entry ${i + 1}`,
        subAction: 'demo-action'
      },
      {
        iteration: i + 1,
        timestamp: new Date().toISOString(),
        userData: {
          userId: `user-${i + 1}`,
          operation: 'demo-operation'
        }
      }
    );
  }

  // Generate summary logs
  for (let i = 0; i < 5; i++) {
    logger.summary(200, 'success', 100 + i * 50, i % 2 === 0 ? undefined : 'Demo reason');
  }

  // Generate error summary
  logger.summary(500, 'error', 250, 'Demo error occurred');

  console.log('Generated logs:');
  console.log('- Detail logs: logs/oauth-detail.log');
  console.log('- Summary logs: logs/oauth-summary.log');

  // Force flush and close
  logger.flush();
  logger.close();

  return {
    detailLogs: 10,
    summaryLogs: 6,
    message: 'Separate file logging demonstration completed'
  };
}

/**
 * OAuth endpoint example with separate file logging
 */
export function createOAuthEndpointWithSeparateLogging() {
  const logger = createProductionSeparateLogger('oauth-service');

  return async function tokenEndpoint(req: any, res: any) {
    const startTime = Date.now();
    const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const requestLogger = logger.setContext({
      transactionId,
      sessionId: req.sessionID || 'no-session',
      clientIp: req.ip
    });

    try {
      // Detail log for request
      requestLogger.info(
        {
          action: 'inbound',
          actionDescription: 'OAuth token request received',
          subAction: req.body.grant_type || 'unknown'
        },
        {
          method: req.method,
          url: req.url,
          body: req.body,
          headers: req.headers
        }
      );

      // Simulate database operations with detail logs
      requestLogger
        .setDependencyMetadata({
          dependency: 'authorization_codes',
          responseTime: 15,
          resultCode: '20000'
        })
        .debug(
          {
            action: 'db.request',
            actionDescription: 'Validate authorization code'
          },
          {
            code: req.body.code,
            client_id: req.body.client_id
          }
        );

      // Simulate token generation
      const tokens = {
        access_token: 'at_' + Math.random().toString(36).substr(2, 40),
        refresh_token: 'rt_' + Math.random().toString(36).substr(2, 40),
        token_type: 'Bearer',
        expires_in: 3600
      };

      // Detail log for response
      requestLogger.info(
        {
          action: 'outbound',
          actionDescription: 'OAuth tokens generated successfully'
        },
        tokens
      );

      // Summary log for performance tracking
      const duration = Date.now() - startTime;
      requestLogger.summary(200, 'success', duration);

      return { status: 200, body: tokens };

    } catch (error: any) {
      const duration = Date.now() - startTime;

      // Detail log for error
      requestLogger.error(
        {
          action: 'outbound',
          actionDescription: 'OAuth token request failed'
        },
        {
          error: error.message,
          stack: error.stack
        }
      );

      // Summary log for error tracking
      requestLogger.summary(400, 'error', duration, error.message);

      return { status: 400, body: { error: 'invalid_request' } };
    }
  };
}

/**
 * Performance analysis example with separate files
 */
export function analyzePerformanceWithSeparateFiles() {
  const logger = createAuditLogger('performance-analyzer');
  
  console.log('Running performance analysis with separate file logging...');

  const operations = ['login', 'token-refresh', 'userinfo', 'logout'];
  const clients = ['web-app', 'mobile-app', 'api-client'];

  // Generate performance data
  for (let i = 0; i < 100; i++) {
    const operation = operations[i % operations.length];
    const client = clients[i % clients.length];
    const responseTime = 50 + Math.random() * 200;
    const success = Math.random() > 0.1; // 90% success rate

    logger.setContext({
      transactionId: `tx-perf-${i}`,
      operation,
      clientType: client
    });

    // Detail log for each operation
    logger.info(
      {
        action: 'inbound',
        actionDescription: `${operation} operation`,
        subAction: client
      },
      {
        operationId: i,
        clientType: client,
        requestTime: new Date().toISOString()
      }
    );

    // Summary log for performance metrics
    logger.summary(
      success ? 200 : 500,
      success ? 'success' : 'error',
      Math.floor(responseTime),
      success ? undefined : 'Simulated error'
    );
  }

  logger.flush();
  logger.close();

  console.log('Performance analysis completed:');
  console.log('- Request details: logs/audit/requests.log');
  console.log('- Performance metrics: logs/audit/performance.log');

  return {
    operations: 100,
    successRate: '90%',
    avgResponseTime: '150ms'
  };
}

export default {
  createSeparateFileLogger,
  createProductionSeparateLogger,
  createStagingSeparateLogger,
  createAuditLogger,
  demonstrateSeparateFileLogging,
  createOAuthEndpointWithSeparateLogging,
  analyzePerformanceWithSeparateFiles
};