# StructuredLogger Configuration Guide

## การกำหนดค่า Logger Destinations

StructuredLogger สามารถกำหนดให้เขียน log ได้ 3 แบบ เพื่อให้เหมาะสมกับ environment และ performance requirements:

### 1. Console Output (Development)
เหมาะสำหรับการ development - ให้ immediate feedback

```typescript
import StructuredLogger, { LogDestination } from './utils/structuredLogger.js';

const logger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.console,
  enableAsync: false  // Synchronous for immediate output
});
```

### 2. File Output (Production)
เหมาะสำหรับ production - เก็บ log ในไฟล์พร้อม rotation และ performance optimization

```typescript
const logger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.file,
  filePath: '/var/log/oauth-service/app.log',
  enableAsync: true,           // Async writing for better performance
  bufferSize: 500,            // Buffer ขนาดใหญ่สำหรับ high throughput
  flushInterval: 3000,        // Flush ทุก 3 วินาที
  rotateSize: 50 * 1024 * 1024, // Rotate เมื่อไฟล์ใหญ่กว่า 50MB
  maxFiles: 10                // เก็บไฟล์ rotated สูงสุด 10 ไฟล์
});
```

### 3. Both Console and File (Staging/Debug)
เหมาะสำหรับ staging หรือ debugging - ดู log ทั้งใน console และเก็บในไฟล์

```typescript
const logger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.both,
  filePath: '/var/log/oauth-service/debug.log',
  enableAsync: true,
  bufferSize: 100,
  flushInterval: 5000,
  rotateSize: 20 * 1024 * 1024,
  maxFiles: 5
});
```

## Performance Configurations

### High-Throughput Configuration
สำหรับ applications ที่มี high traffic

```typescript
const highPerfLogger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.file,
  filePath: '/var/log/oauth-service/high-perf.log',
  enableAsync: true,
  bufferSize: 1000,           // Buffer ขนาดใหญ่มาก
  flushInterval: 1000,        // Flush ทุกวินาที
  rotateSize: 100 * 1024 * 1024, // 100MB rotation
  maxFiles: 20
});
```

### Low-Latency Configuration
สำหรับ applications ที่ต้องการ immediate write

```typescript
const lowLatencyLogger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.both,
  filePath: '/var/log/oauth-service/immediate.log',
  enableAsync: false,         // Synchronous writing
  rotateSize: 10 * 1024 * 1024,
  maxFiles: 3
});
```

## Environment-Based Factory

```typescript
import { createLoggerForEnvironment } from './utils/loggerConfigurations.js';

// Auto-configure based on NODE_ENV
const logger = createLoggerForEnvironment(
  process.env.NODE_ENV as 'development' | 'staging' | 'production',
  'oauth-service'
);
```

## การใช้งานใน OAuth Endpoints

### Token Endpoint with File Logging

```typescript
import express from 'express';
import { createProductionLogger } from './utils/loggerConfigurations.js';

const logger = createProductionLogger('oauth-service');

app.post('/oauth/token', async (req, res) => {
  const startTime = Date.now();
  const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  
  const requestLogger = logger.setContext({
    transactionId,
    sessionId: req.sessionID || 'no-session'
  });

  try {
    // Log with masking
    requestLogger.info(
      {
        action: 'inbound',
        actionDescription: 'OAuth token request'
      },
      req.body,
      [
        { field: 'client_secret', type: MaskingType.full },
        { field: 'code', type: MaskingType.partial }
      ]
    );

    // Process request...
    const tokens = await processTokenRequest(req.body);

    // Log success
    const duration = Date.now() - startTime;
    requestLogger.summary(200, 'success', duration);

    res.json(tokens);

  } catch (error) {
    const duration = Date.now() - startTime;
    requestLogger.summary(400, 'error', duration, error.message);
    res.status(400).json({ error: 'invalid_request' });
  }
});
```

## Performance Monitoring

```typescript
import { LoggerPerformanceMonitor } from './utils/loggerConfigurations.js';

// Monitor performance
const logger = createHighPerformanceLogger('oauth-service');

// ใน high-throughput scenario
for (let i = 0; i < 10000; i++) {
  LoggerPerformanceMonitor.startMeasurement(`log-${i}`);
  
  logger.info(
    { action: 'inbound', actionDescription: 'Performance test' },
    { iteration: i, data: generateTestData() }
  );
  
  LoggerPerformanceMonitor.endMeasurement(`log-${i}`);
}

// Check performance stats
const stats = LoggerPerformanceMonitor.getPerformanceStats();
console.log('Write Latency:', stats.writeLatency);
console.log('Buffer Utilization:', stats.bufferUtilization);
```

## Graceful Shutdown

```typescript
// Setup graceful shutdown สำหรับ production
process.on('SIGTERM', () => {
  console.log('Shutting down gracefully...');
  logger.flush();  // Force flush remaining buffer
  logger.close();  // Cleanup resources
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.flush();
  logger.close();
  process.exit(0);
});
```

## File Rotation และ Management

### Automatic File Rotation
เมื่อไฟล์ log มีขนาดเกิน `rotateSize`:
- `app.log` → `app.1.log`
- `app.1.log` → `app.2.log`
- ไฟล์เก่าสุดจะถูกลบเมื่อเกิน `maxFiles`

### Log Directory Structure
```
/var/log/oauth-service/
├── app.log           # Current log file
├── app.1.log         # Previous log file
├── app.2.log         # Older log file
└── ...
```

## Performance Considerations

### Buffer Size vs Memory Usage
- **Small buffer (50-100)**: ใช้ memory น้อย, write บ่อย
- **Large buffer (500-1000)**: ใช้ memory มาก, write น้อย, throughput สูง

### Flush Interval vs Latency
- **Short interval (1000ms)**: Latency ต่ำ, CPU usage สูง
- **Long interval (5000ms)**: Latency สูง, CPU usage ต่ำ

### Async vs Sync Writing
- **Async**: Performance ดี, non-blocking, เสี่ยงสูญหายเมื่อ crash
- **Sync**: Performance ต่ำ, blocking, ปลอดภัยกว่า

## Best Practices

1. **Development**: ใช้ console output สำหรับ immediate feedback
2. **Staging**: ใช้ both destinations สำหรับ debugging
3. **Production**: ใช้ file output พร้อม large buffer และ async writing
4. **High-traffic**: ใช้ large buffer size และ short flush interval
5. **Critical applications**: ใช้ sync writing หรือ immediate flush
6. **Always**: Setup graceful shutdown handlers

## Example Configurations by Use Case

```typescript
// Development
const devLogger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.console
});

// Production API Server
const prodLogger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.file,
  filePath: '/var/log/oauth/api.log',
  enableAsync: true,
  bufferSize: 500,
  flushInterval: 3000,
  rotateSize: 50 * 1024 * 1024,
  maxFiles: 10
});

// High-frequency batch processing
const batchLogger = new StructuredLogger('batch-service', {}, {
  destination: LogDestination.file,
  filePath: '/var/log/batch/processing.log',
  enableAsync: true,
  bufferSize: 2000,
  flushInterval: 500,
  rotateSize: 200 * 1024 * 1024,
  maxFiles: 50
});
```