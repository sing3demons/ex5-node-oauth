# Separate File Logging Guide

คู่มือการใช้งาน Separate File Logging สำหรับ StructuredLogger ที่ช่วยให้คุณสามารถแยกไฟล์ log ระหว่าง detail logs และ summary logs เพื่อการจัดการและวิเคราะห์ที่ดีขึ้น

## Overview

Separate File Logging ช่วยให้คุณสามารถ:
- แยก detail logs (inbound/outbound/db operations) และ summary logs (performance metrics) ไปคนละไฟล์
- จัดการและวิเคราะห์ logs ได้ง่ายขึ้น
- ลดขนาดไฟล์ log แต่ละไฟล์
- เพิ่มประสิทธิภาพในการค้นหาและประมวลผล logs

## Configuration

### Basic Separate Files Configuration

```typescript
import StructuredLogger, { LogDestination } from './utils/structuredLogger.js';

const logger = new StructuredLogger('oauth-service', {}, {
  destination: LogDestination.file,
  separateFiles: true,
  detailFilePath: './logs/oauth-detail.log',
  summaryFilePath: './logs/oauth-summary.log',
  enableAsync: true,
  bufferSize: 100,
  flushInterval: 5000,
  rotateSize: 50 * 1024 * 1024, // 50MB
  maxFiles: 10
});
```

### Configuration Options

| Option | Type | Description | Default |
|--------|------|-------------|---------|
| `separateFiles` | boolean | เปิดใช้งาน separate file logging | `false` |
| `detailFilePath` | string | path สำหรับ detail logs | required เมื่อ `separateFiles: true` |
| `summaryFilePath` | string | path สำหรับ summary logs | required เมื่อ `separateFiles: true` |
| `destination` | enum | console, file, หรือ both | `console` |
| `enableAsync` | boolean | เปิดใช้งาน async writing | `true` |
| `bufferSize` | number | ขนาด buffer (50-2000) | `100` |
| `flushInterval` | number | interval การ flush (ms) | `5000` |
| `rotateSize` | number | ขนาดไฟล์สำหรับ rotation (bytes) | `10MB` |
| `maxFiles` | number | จำนวนไฟล์สูงสุดที่เก็บไว้ | `5` |

## Log Types

### Detail Logs
จะถูกเขียนลงใน `detailFilePath` และประกอบด้วย:
- **inbound**: คำขอที่เข้ามา
- **outbound**: การตอบกลับที่ส่งออก
- **db.request**: การเรียกใช้ database
- **db.response**: การตอบกลับจาก database
- **cache.request**: การเรียกใช้ cache
- **cache.response**: การตอบกลับจาก cache
- **external.request**: การเรียกใช้ external service
- **external.response**: การตอบกลับจาก external service

### Summary Logs
จะถูกเขียนลงใน `summaryFilePath` และประกอบด้วย:
- Performance metrics (response time, status code)
- Request completion status
- Success/Error summaries

## Usage Examples

### 1. Production Environment Setup

```typescript
export const createProductionLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.file,
    separateFiles: true,
    detailFilePath: '/var/log/oauth/detail.log',
    summaryFilePath: '/var/log/oauth/summary.log',
    enableAsync: true,
    bufferSize: 500,
    flushInterval: 3000,
    rotateSize: 100 * 1024 * 1024, // 100MB
    maxFiles: 20
  });
};
```

### 2. Development Environment Setup

```typescript
export const createDevelopmentLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.both, // Console + Files
    separateFiles: true,
    detailFilePath: './logs/dev-detail.log',
    summaryFilePath: './logs/dev-summary.log',
    enableAsync: false, // Synchronous for debugging
    rotateSize: 10 * 1024 * 1024, // 10MB
    maxFiles: 3
  });
};
```

### 3. Audit Logging Setup

```typescript
export const createAuditLogger = (service: string = 'oauth-service') => {
  return new StructuredLogger(service, {}, {
    destination: LogDestination.file,
    separateFiles: true,
    detailFilePath: '/var/log/audit/requests.log',
    summaryFilePath: '/var/log/audit/performance.log',
    enableAsync: true,
    bufferSize: 200,
    flushInterval: 2000, // More frequent flush for audit
    rotateSize: 50 * 1024 * 1024,
    maxFiles: 30 // Keep more audit files
  });
};
```

### 4. OAuth Endpoint with Separate Logging

```typescript
export function createTokenEndpoint() {
  const logger = createProductionLogger('token-endpoint');

  return async function(req: any, res: any) {
    const startTime = Date.now();
    const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const requestLogger = logger.setContext({
      transactionId,
      sessionId: req.sessionID,
      clientIp: req.ip
    });

    try {
      // Detail log สำหรับ request
      requestLogger.info(
        {
          action: 'inbound',
          actionDescription: 'OAuth token request received',
          subAction: req.body.grant_type
        },
        {
          method: req.method,
          url: req.url,
          clientId: req.body.client_id
        }
      );

      // Database operations (detail logs)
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

      // Response detail log
      requestLogger.info(
        {
          action: 'outbound',
          actionDescription: 'OAuth tokens generated successfully'
        },
        { tokenType: 'Bearer', expiresIn: 3600 }
      );

      // Summary log สำหรับ performance
      const duration = Date.now() - startTime;
      requestLogger.summary(200, 'success', duration);

      res.json({ 
        access_token: 'generated_token',
        token_type: 'Bearer',
        expires_in: 3600
      });

    } catch (error: any) {
      const duration = Date.now() - startTime;

      // Error detail log
      requestLogger.error(
        {
          action: 'outbound',
          actionDescription: 'Token request failed'
        },
        { error: error.message }
      );

      // Error summary log
      requestLogger.summary(400, 'error', duration, error.message);

      res.status(400).json({ error: 'invalid_request' });
    }
  };
}
```

## File Structure และ Content

### Detail Log File (detail.log)
```json
{"timestamp":"2025-11-02T05:30:15.123Z","level":"info","type":"detail","service":"oauth-service","transactionId":"tx-123","action":"inbound","actionDescription":"OAuth token request received","subAction":"authorization_code","method":"POST","url":"/token","clientId":"web-app"}

{"timestamp":"2025-11-02T05:30:15.138Z","level":"debug","type":"detail","service":"oauth-service","transactionId":"tx-123","action":"db.request","actionDescription":"Validate authorization code","dependency":"authorization_codes","responseTime":15,"resultCode":"20000","code":"auth_code_123","client_id":"web-app"}

{"timestamp":"2025-11-02T05:30:15.155Z","level":"info","type":"detail","service":"oauth-service","transactionId":"tx-123","action":"outbound","actionDescription":"OAuth tokens generated successfully","tokenType":"Bearer","expiresIn":3600}
```

### Summary Log File (summary.log)
```json
{"timestamp":"2025-11-02T05:30:15.156Z","level":"info","type":"summary","service":"oauth-service","transactionId":"tx-123","status":200,"result":"success","durMs":33}

{"timestamp":"2025-11-02T05:30:16.789Z","level":"info","type":"summary","service":"oauth-service","transactionId":"tx-124","status":400,"result":"error","durMs":25,"reason":"Invalid client credentials"}
```

## Performance Considerations

### Buffer Management
- แต่ละไฟล์มี buffer แยกกัน (detailBuffer และ summaryBuffer)
- Buffer size ควรปรับตาม traffic volume
- การ flush เกิดขึ้นเมื่อ buffer เต็มหรือถึง flush interval

### File Rotation
- แต่ละไฟล์ rotate แยกอิสระ
- Detail logs มักจะมีขนาดใหญ่กว่า summary logs
- ควรตั้ง rotateSize ให้เหมาะสมกับประเภท log

### Async vs Sync Writing
```typescript
// Production - ใช้ async
{
  enableAsync: true,
  bufferSize: 500,
  flushInterval: 3000
}

// Development/Testing - ใช้ sync
{
  enableAsync: false
}
```

## Monitoring และ Analysis

### Detail Log Analysis
```bash
# ดู inbound requests
grep '"action":"inbound"' detail.log | jq .

# ดู database operations
grep '"action":"db.request"' detail.log | jq .

# ดู errors
grep '"level":"error"' detail.log | jq .
```

### Summary Log Analysis
```bash
# ดู performance metrics
grep '"result":"success"' summary.log | jq '.durMs' | sort -n

# ดู error rate
grep '"result":"error"' summary.log | wc -l

# ดู status code distribution
grep '"status"' summary.log | jq '.status' | sort | uniq -c
```

### Log Aggregation Tools
```typescript
// ใช้ tools เช่น ELK Stack, Grafana, หรือ custom analyzers
export function createLogAggregator() {
  return {
    detailLogPath: '/var/log/oauth/detail.log',
    summaryLogPath: '/var/log/oauth/summary.log',
    // Configure your log aggregation tools here
  };
}
```

## Best Practices

### 1. File Path Management
```typescript
// ใช้ environment-specific paths
const logBasePath = process.env.LOG_PATH || './logs';
const detailFilePath = path.join(logBasePath, 'oauth-detail.log');
const summaryFilePath = path.join(logBasePath, 'oauth-summary.log');
```

### 2. Error Handling
```typescript
// Always handle logger errors gracefully
logger.on('error', (error) => {
  console.error('Logger error:', error);
  // Fallback to console logging or alternative method
});
```

### 3. Resource Management
```typescript
// Proper cleanup
process.on('SIGINT', () => {
  logger.flush();
  logger.close();
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.flush();
  logger.close();
  process.exit(0);
});
```

### 4. Configuration Validation
```typescript
// Validate configuration before creating logger
function validateLoggerConfig(config: Partial<LoggerConfig>) {
  if (config.separateFiles && (!config.detailFilePath || !config.summaryFilePath)) {
    throw new Error('detailFilePath and summaryFilePath are required when separateFiles is true');
  }
  
  if (config.bufferSize && (config.bufferSize < 50 || config.bufferSize > 2000)) {
    throw new Error('bufferSize must be between 50 and 2000');
  }
  
  return true;
}
```

## Troubleshooting

### Common Issues

1. **Files not created**
   - ตรวจสอบ directory permissions
   - ตรวจสอบ file paths
   - เรียก `logger.flush()` และ `logger.close()` อย่างถูกต้อง

2. **Performance issues**
   - ลดขนาด bufferSize
   - เพิ่ม flushInterval
   - ใช้ async writing

3. **Disk space issues**
   - ปรับ rotateSize ให้เล็กลง
   - ลด maxFiles
   - ตั้ง log cleanup job

4. **Log loss**
   - เรียก `flush()` ก่อน process exit
   - ใช้ proper signal handlers
   - Monitor buffer levels

## Examples Repository

ดูตัวอย่างเพิ่มเติมได้ที่:
- `src/utils/separateFileLogger.ts` - Configuration examples
- `tests/separateFiles.test.ts` - Test cases และ usage patterns
- `docs/logger-configuration-guide.md` - General logger configuration

## Migration จาก Single File

```typescript
// Before (single file)
const logger = new StructuredLogger('service', {}, {
  destination: LogDestination.file,
  filePath: './logs/application.log'
});

// After (separate files)
const logger = new StructuredLogger('service', {}, {
  destination: LogDestination.file,
  separateFiles: true,
  detailFilePath: './logs/application-detail.log',
  summaryFilePath: './logs/application-summary.log'
});
```

Separate File Logging จะช่วยให้การจัดการและวิเคราะห์ logs ของ OAuth2/OIDC server มีประสิทธิภาพมากขึ้น โดยเฉพาะในระบบที่มี traffic สูง