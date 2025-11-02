# StructuredLogger Usage Guide

## Overview

The `StructuredLogger` class provides comprehensive structured logging capabilities for the OAuth2/OIDC server with support for field masking, dependency metadata, and method chaining.

## Basic Usage

```typescript
import StructuredLogger, { MaskingType } from './utils/structuredLogger.js';

// Create logger with service name and context
const logger = new StructuredLogger('oauth-service', {
  transactionId: 'tx-123',
  sessionId: 'session-456'
});

// Log detail information
logger.info(
  { 
    action: 'inbound', 
    actionDescription: 'OAuth token request',
    subAction: 'authorization-code'
  },
  { 
    grant_type: 'authorization_code',
    code: 'abc123',
    client_id: 'client-app'
  }
);

// Log summary
logger.summary(200, 'success', 150);
```

## Method Chaining

All methods return `this` for fluent chaining:

```typescript
logger
  .setContext({ transactionId: 'tx-789' })
  .update('sessionId', 'session-101')
  .setDependencyMetadata({ 
    dependency: 'users_collection', 
    responseTime: 25,
    resultCode: '20000'
  })
  .info(
    { action: 'db.request', actionDescription: 'Find user by ID' },
    { userId: '12345', query: 'findOne' }
  )
  .summary(200, 'success', 175);
```

## Masking Sensitive Data

### Simple Field Masking

```typescript
const maskingRules = [
  { field: 'password', type: MaskingType.full },
  { field: 'email', type: MaskingType.email },
  { field: 'fullName', type: MaskingType.lastname },
  { field: 'phone', type: MaskingType.partial }
];

logger.info(
  { action: 'inbound', actionDescription: 'User registration' },
  {
    email: 'john.doe@example.com',
    password: 'secret123',
    fullName: 'John Doe',
    phone: '1234567890'
  },
  maskingRules
);

// Output message will contain:
// {
//   "email": "j***e@example.com",
//   "password": "[REDACTED]", 
//   "fullName": "John D**",
//   "phone": "1***0"
// }
```

### Array Masking with Wildcards

```typescript
const users = [
  { username: 'user1', password: 'pass1', email: 'user1@example.com' },
  { username: 'user2', password: 'pass2', email: 'user2@example.com' }
];

const arrayMaskingRules = [
  { field: 'users.*.password', type: MaskingType.full, isArray: true },
  { field: 'users.*.email', type: MaskingType.email, isArray: true }
];

logger.info(
  { action: 'db.response', actionDescription: 'User list retrieved' },
  { users },
  arrayMaskingRules
);
```

## OAuth Integration Examples

### Token Exchange Endpoint

```typescript
import StructuredLogger from '../utils/structuredLogger.js';

// In your OAuth route handler
app.post('/oauth/token', async (req, res) => {
  const startTime = Date.now();
  const transactionId = generateTransactionId();
  
  const logger = new StructuredLogger('oauth-service', {
    transactionId,
    sessionId: req.session?.id
  });

  try {
    // Log incoming request
    logger.info(
      {
        action: 'inbound',
        actionDescription: 'Token exchange request',
        subAction: req.body.grant_type
      },
      req.body,
      [
        { field: 'client_secret', type: MaskingType.full },
        { field: 'code', type: MaskingType.partial }
      ]
    );

    // Database query with dependency metadata  
    const user = await logger
      .setDependencyMetadata({
        dependency: 'users_collection',
        responseTime: 45,
        resultCode: '20000'
      })
      .info(
        { action: 'db.request', actionDescription: 'Validate authorization code' },
        { code: req.body.code, client_id: req.body.client_id }
      );

    // Generate tokens
    const tokens = await generateTokens(user);
    
    // Log outbound response
    logger.info(
      {
        action: 'outbound',
        actionDescription: 'Token exchange response'
      },
      tokens,
      [
        { field: 'access_token', type: MaskingType.partial },
        { field: 'refresh_token', type: MaskingType.partial }
      ]
    );

    // Log summary
    const duration = Date.now() - startTime;
    logger.summary(200, 'success', duration);

    res.json(tokens);
    
  } catch (error) {
    const duration = Date.now() - startTime;
    
    logger.error(
      {
        action: 'outbound', 
        actionDescription: 'Token exchange error'
      },
      { 
        error: error.message,
        stack: error.stack
      }
    );
    
    logger.summary(500, 'error', duration, error.message);
    
    res.status(500).json({ error: 'Internal server error' });
  }
});
```

### User Authentication

```typescript
app.post('/auth/login', async (req, res) => {
  const logger = new StructuredLogger('auth-service');
  
  logger
    .setContext({ 
      transactionId: generateTransactionId(),
      action: 'user-authentication'
    })
    .info(
      { 
        action: 'inbound',
        actionDescription: 'User login attempt'
      },
      req.body,
      [
        { field: 'password', type: MaskingType.full },
        { field: 'email', type: MaskingType.email }
      ]
    );

  try {
    const user = await validateCredentials(req.body.email, req.body.password);
    
    logger
      .update('userId', user.id)
      .summary(200, 'success');
      
    res.json({ success: true, userId: user.id });
    
  } catch (error) {
    logger
      .summary(401, 'error', undefined, 'Invalid credentials');
      
    res.status(401).json({ error: 'Invalid credentials' });
  }
});
```

## Log Output Format

### Detail Log
```json
{
  "timestamp": "2024-11-02T04:30:15.123Z",
  "level": "info",
  "type": "detail", 
  "service": "oauth-service",
  "transactionId": "tx-123",
  "sessionId": "session-456",
  "recordName": "user-auth",
  "action": "inbound",
  "actionDescription": "OAuth token request",
  "subAction": "authorization-code",
  "message": "{\"grant_type\":\"authorization_code\",\"code\":\"a***3\",\"client_id\":\"client-app\"}",
  "dependency": "users_collection",
  "responseTime": 25,
  "resultCode": "20000"
}
```

### Summary Log
```json
{
  "timestamp": "2024-11-02T04:30:15.298Z",
  "level": "info",
  "type": "summary",
  "service": "oauth-service", 
  "transactionId": "tx-123",
  "sessionId": "session-456",
  "status": 200,
  "result": "success",
  "durMs": 175
}
```

## Masking Types

- `MaskingType.full`: `[REDACTED]`
- `MaskingType.partial`: `a***e` (first and last character with stars)
- `MaskingType.lastname`: `John D**` (mask last name)
- `MaskingType.email`: `j***e@example.com` (mask email local part)
- `MaskingType.none`: No masking applied

## Performance Considerations

1. **Deep Cloning**: Data is deep cloned before masking to prevent mutation
2. **Lazy Evaluation**: Masking is only applied when rules are provided
3. **Memory Management**: Dependency metadata is cleared after each log entry
4. **JSON Serialization**: Large objects in message field may impact performance

## Best Practices

1. **Use Consistent Transaction IDs**: Generate unique transaction IDs for request tracing
2. **Mask Sensitive Data**: Always mask passwords, tokens, and PII
3. **Include Dependency Metadata**: Add response times and result codes for external calls
4. **Use Appropriate Log Levels**: Info for normal flow, warn/error for issues
5. **Chain Methods**: Use fluent interface for cleaner code
6. **Summary Logs**: Always log request completion with duration