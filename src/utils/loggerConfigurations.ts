import StructuredLogger, { LogDestination, LoggerConfig } from './structuredLogger.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configuration examples for different environments

/**
 * Development configuration - Console only for immediate feedback
 */
export const createDevelopmentLogger = (service: string = 'oauth-service') => {
  const config: Partial<LoggerConfig> = {
    destination: LogDestination.console,
    enableAsync: false
  };

  return new StructuredLogger(service, {}, config);
};

/**
 * Production configuration - File only with high performance settings
 */
export const createProductionLogger = (service: string = 'oauth-service') => {
  const config: Partial<LoggerConfig> = {
    destination: LogDestination.file,
    filePath: join(__dirname, '../../logs/oauth-service.log'),
    enableAsync: true,
    bufferSize: 500,        // Larger buffer for better performance
    flushInterval: 3000,    // Flush every 3 seconds
    rotateSize: 50 * 1024 * 1024, // 50MB rotation
    maxFiles: 10
  };

  return new StructuredLogger(service, {}, config);
};

/**
 * Staging configuration - Both console and file for debugging
 */
export const createStagingLogger = (service: string = 'oauth-service') => {
  const config: Partial<LoggerConfig> = {
    destination: LogDestination.both,
    filePath: join(__dirname, '../../logs/oauth-service-staging.log'),
    enableAsync: true,
    bufferSize: 100,
    flushInterval: 5000,
    rotateSize: 20 * 1024 * 1024, // 20MB rotation
    maxFiles: 5
  };

  return new StructuredLogger(service, {}, config);
};

/**
 * High-performance configuration for high-throughput scenarios
 */
export const createHighPerformanceLogger = (service: string = 'oauth-service') => {
  const config: Partial<LoggerConfig> = {
    destination: LogDestination.file,
    filePath: join(__dirname, '../../logs/oauth-service-hp.log'),
    enableAsync: true,
    bufferSize: 1000,       // Very large buffer
    flushInterval: 1000,    // Flush every second
    rotateSize: 100 * 1024 * 1024, // 100MB rotation
    maxFiles: 20
  };

  return new StructuredLogger(service, {}, config);
};

/**
 * Debug configuration with immediate file writing
 */
export const createDebugLogger = (service: string = 'oauth-service') => {
  const config: Partial<LoggerConfig> = {
    destination: LogDestination.both,
    filePath: join(__dirname, '../../logs/oauth-service-debug.log'),
    enableAsync: false,     // Immediate writing for debugging
    rotateSize: 10 * 1024 * 1024, // 10MB rotation
    maxFiles: 3
  };

  return new StructuredLogger(service, {}, config);
};

/**
 * Custom logger factory based on environment
 */
export const createLoggerForEnvironment = (
  environment: 'development' | 'staging' | 'production' | 'debug' | 'high-performance',
  service: string = 'oauth-service'
) => {
  switch (environment) {
    case 'development':
      return createDevelopmentLogger(service);
    case 'staging':
      return createStagingLogger(service);
    case 'production':
      return createProductionLogger(service);
    case 'debug':
      return createDebugLogger(service);
    case 'high-performance':
      return createHighPerformanceLogger(service);
    default:
      return createDevelopmentLogger(service);
  }
};

/**
 * Performance monitoring utilities
 */
export class LoggerPerformanceMonitor {
  private static startTimes = new Map<string, number>();
  private static writeLatencies: number[] = [];
  private static bufferSizes: number[] = [];

  static startMeasurement(id: string): void {
    this.startTimes.set(id, Date.now());
  }

  static endMeasurement(id: string): number {
    const startTime = this.startTimes.get(id);
    if (!startTime) return 0;
    
    const latency = Date.now() - startTime;
    this.writeLatencies.push(latency);
    this.startTimes.delete(id);
    
    // Keep only last 1000 measurements
    if (this.writeLatencies.length > 1000) {
      this.writeLatencies = this.writeLatencies.slice(-1000);
    }
    
    return latency;
  }

  static recordBufferSize(size: number): void {
    this.bufferSizes.push(size);
    if (this.bufferSizes.length > 100) {
      this.bufferSizes = this.bufferSizes.slice(-100);
    }
  }

  static getPerformanceStats() {
    const latencies = this.writeLatencies;
    const bufferSizes = this.bufferSizes;

    return {
      writeLatency: {
        avg: latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0,
        min: latencies.length ? Math.min(...latencies) : 0,
        max: latencies.length ? Math.max(...latencies) : 0,
        count: latencies.length
      },
      bufferUtilization: {
        avg: bufferSizes.length ? bufferSizes.reduce((a, b) => a + b, 0) / bufferSizes.length : 0,
        max: bufferSizes.length ? Math.max(...bufferSizes) : 0,
        current: bufferSizes[bufferSizes.length - 1] || 0
      }
    };
  }

  static reset(): void {
    this.startTimes.clear();
    this.writeLatencies = [];
    this.bufferSizes = [];
  }
}

/**
 * Example usage with performance optimization
 */
export function demonstrateLoggerPerformance() {
  // High-performance logger for production
  const logger = createHighPerformanceLogger('performance-test');

  // Simulate high-throughput logging
  const startTime = Date.now();
  const iterations = 10000;

  console.log(`Starting performance test with ${iterations} log entries...`);

  for (let i = 0; i < iterations; i++) {
    LoggerPerformanceMonitor.startMeasurement(`log-${i}`);
    
    logger
      .setContext({ 
        transactionId: `tx-${i}`,
        batchId: Math.floor(i / 100)
      })
      .info(
        {
          action: 'inbound',
          actionDescription: 'Performance test log entry'
        },
        {
          iteration: i,
          timestamp: Date.now(),
          data: {
            userId: `user-${i % 1000}`,
            operation: 'test-operation',
            metadata: { index: i, batch: Math.floor(i / 100) }
          }
        }
      );

    LoggerPerformanceMonitor.endMeasurement(`log-${i}`);
  }

  const totalTime = Date.now() - startTime;
  const stats = LoggerPerformanceMonitor.getPerformanceStats();

  console.log(`Performance test completed in ${totalTime}ms`);
  console.log(`Throughput: ${(iterations / totalTime * 1000).toFixed(2)} logs/second`);
  console.log('Performance stats:', JSON.stringify(stats, null, 2));

  // Force flush before closing
  logger.flush();
  logger.close();

  return { totalTime, throughput: iterations / totalTime * 1000, stats };
}

export default {
  createDevelopmentLogger,
  createProductionLogger,
  createStagingLogger,
  createHighPerformanceLogger,
  createDebugLogger,
  createLoggerForEnvironment,
  LoggerPerformanceMonitor,
  demonstrateLoggerPerformance
};