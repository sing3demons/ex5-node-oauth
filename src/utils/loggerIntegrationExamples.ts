import StructuredLogger, { MaskingType } from '../utils/structuredLogger.js';

// Example: Integrating StructuredLogger into OAuth token endpoint
export function integrateLoggerExample() {
  // This is a demonstration of how to integrate the StructuredLogger
  // into existing OAuth endpoints

  const mockTokenExchange = async (req: any) => {
    const startTime = Date.now();
    const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    // Initialize logger with service and context
    const logger = new StructuredLogger('oauth-service', {
      transactionId,
      sessionId: req.sessionID || 'no-session',
      recordName: 'token-exchange'
    });

    try {
      // Log incoming request with sensitive data masked
      logger.info(
        {
          action: 'inbound',
          actionDescription: 'OAuth token exchange request',
          subAction: req.body.grant_type || 'unknown'
        },
        {
          grant_type: req.body.grant_type,
          client_id: req.body.client_id,
          code: req.body.code,
          redirect_uri: req.body.redirect_uri,
          code_verifier: req.body.code_verifier,
          client_secret: req.body.client_secret
        },
        [
          { field: 'client_secret', type: MaskingType.full },
          { field: 'code', type: MaskingType.partial },
          { field: 'code_verifier', type: MaskingType.partial }
        ]
      );

      // Database validation with dependency metadata
      logger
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
          },
          [
            { field: 'code', type: MaskingType.partial }
          ]
        );

      // Simulate user lookup
      logger
        .update('dependency', 'users')
        .update('responseTime', 8)
        .update('resultCode', '20000')
        .debug(
          {
            action: 'db.request',
            actionDescription: 'Fetch user details'
          },
          {
            userId: 'user-123',
            query: 'findById'
          }
        );

      // Generate tokens
      const mockTokens = {
        access_token: 'at_1234567890abcdef',
        refresh_token: 'rt_abcdef1234567890',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'read write'
      };

      // Log successful token generation
      logger.info(
        {
          action: 'outbound',
          actionDescription: 'Token exchange successful'
        },
        mockTokens,
        [
          { field: 'access_token', type: MaskingType.partial },
          { field: 'refresh_token', type: MaskingType.partial }
        ]
      );

      // Log success summary
      const duration = Date.now() - startTime;
      logger.summary(200, 'success', duration);

      return { status: 200, body: mockTokens };

    } catch (error: any) {
      const duration = Date.now() - startTime;

      // Log error details
      logger.error(
        {
          action: 'outbound',
          actionDescription: 'Token exchange failed'
        },
        {
          error: error.message,
          code: error.code || 'UNKNOWN_ERROR',
          stack: error.stack
        }
      );

      // Log error summary
      logger.summary(400, 'error', duration, error.message);

      return { status: 400, body: { error: 'invalid_request' } };
    }
  };

  // Example usage with chaining for complex flows
  const mockUserInfoEndpoint = async (accessToken: string) => {
    const logger = new StructuredLogger('oauth-service');

    return logger
      .setContext({
        transactionId: `tx-userinfo-${Date.now()}`,
        action: 'userinfo-request'
      })
      .info(
        {
          action: 'inbound',
          actionDescription: 'UserInfo endpoint request'
        },
        { authorization: `Bearer ${accessToken}` },
        [
          { field: 'authorization', type: MaskingType.partial }
        ]
      )
      .setDependencyMetadata({
        dependency: 'token_validation',
        responseTime: 12,
        resultCode: '20000'
      })
      .debug(
        {
          action: 'db.request',
          actionDescription: 'Validate access token'
        },
        { token: accessToken },
        [
          { field: 'token', type: MaskingType.partial }
        ]
      )
      .info(
        {
          action: 'outbound',
          actionDescription: 'UserInfo response'
        },
        {
          sub: 'user-123',
          email: 'john.doe@example.com',
          name: 'John Doe',
          picture: 'https://example.com/avatar.jpg'
        },
        [
          { field: 'email', type: MaskingType.email },
          { field: 'name', type: MaskingType.lastname }
        ]
      )
      .summary(200, 'success', 67);
  };

  return {
    mockTokenExchange,
    mockUserInfoEndpoint
  };
}

// Example of logging OAuth flows with array data
export function logOAuthFlowsExample() {
  const logger = new StructuredLogger('oauth-service');

  // Log multiple client requests with array masking
  const clients = [
    { client_id: 'app1', client_secret: 'secret1', redirect_uri: 'https://app1.com/callback' },
    { client_id: 'app2', client_secret: 'secret2', redirect_uri: 'https://app2.com/callback' }
  ];

  logger
    .setContext({ transactionId: 'tx-bulk-validation' })
    .info(
      {
        action: 'db.request',
        actionDescription: 'Bulk client validation'
      },
      { clients },
      [
        { field: 'clients.*.client_secret', type: MaskingType.full, isArray: true }
      ]
    );

  // Log user permissions with nested array masking
  const userWithRoles = {
    userId: 'user-123',
    email: 'admin@example.com',
    roles: [
      { name: 'admin', permissions: ['read', 'write', 'delete'] },
      { name: 'user', permissions: ['read'] }
    ],
    sessions: [
      { sessionId: 'sess1', token: 'token1', lastAccess: '2024-11-02T10:00:00Z' },
      { sessionId: 'sess2', token: 'token2', lastAccess: '2024-11-02T09:00:00Z' }
    ]
  };

  logger
    .update('transactionId', 'tx-user-audit')
    .info(
      {
        action: 'db.response',
        actionDescription: 'User session audit'
      },
      userWithRoles,
      [
        { field: 'email', type: MaskingType.email },
        { field: 'sessions.*.token', type: MaskingType.partial, isArray: true }
      ]
    );

  return logger;
}

// Performance monitoring example
export function performanceMonitoringExample() {
  const logger = new StructuredLogger('oauth-service');

  // Monitor OAuth flow performance
  const monitorOAuthPerformance = async () => {
    const steps = [
      { name: 'validate_client', duration: 15 },
      { name: 'authenticate_user', duration: 45 },
      { name: 'generate_code', duration: 8 },
      { name: 'store_session', duration: 22 }
    ];

    logger.setContext({
      transactionId: 'tx-perf-monitor',
      recordName: 'oauth-flow-performance'
    });

    for (const step of steps) {
      logger
        .setDependencyMetadata({
          dependency: step.name,
          responseTime: step.duration,
          resultCode: '20000'
        })
        .debug(
          {
            action: 'db.request',
            actionDescription: `OAuth step: ${step.name}`
          },
          { stepName: step.name, metrics: { duration: step.duration } }
        );
    }

    const totalDuration = steps.reduce((sum, step) => sum + step.duration, 0);
    
    logger.summary(200, 'success', totalDuration);

    return { totalDuration, steps };
  };

  return { monitorOAuthPerformance };
}

export default { 
  integrateLoggerExample, 
  logOAuthFlowsExample, 
  performanceMonitoringExample 
};