import express from 'express';
import { createLoggerForEnvironment } from '../utils/loggerConfigurations.js';
import { MaskingType } from '../utils/structuredLogger.js';

// Create logger based on environment
const env = process.env.NODE_ENV || 'development';
const logger = createLoggerForEnvironment(env as any, 'oauth-service');

// Enhanced OAuth Token Endpoint with configurable logging
export function createTokenEndpointWithLogging() {
  const router = express.Router();

  router.post('/token', async (req, res) => {
    const startTime = Date.now();
    const transactionId = `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    // Create request-scoped logger
    const requestLogger = logger
      .setContext({
        transactionId,
        sessionId: (req as any).sessionID || 'no-session',
        recordName: 'oauth-token-exchange',
        clientIp: req.ip,
        userAgent: req.get('User-Agent')
      });

    try {
      // Log incoming request with sensitive data masking
      requestLogger.info(
        {
          action: 'inbound',
          actionDescription: 'OAuth token exchange request',
          subAction: req.body.grant_type || 'unknown'
        },
        {
          method: req.method,
          url: req.url,
          headers: {
            'content-type': req.get('content-type'),
            'authorization': req.get('authorization')
          },
          body: req.body
        },
        [
          { field: 'headers.authorization', type: MaskingType.partial },
          { field: 'body.client_secret', type: MaskingType.full },
          { field: 'body.code', type: MaskingType.partial },
          { field: 'body.code_verifier', type: MaskingType.partial },
          { field: 'body.refresh_token', type: MaskingType.partial }
        ]
      );

      // Validate grant type
      const grantType = req.body.grant_type;
      if (!grantType) {
        throw new Error('Missing grant_type parameter');
      }

      let tokens;
      
      switch (grantType) {
        case 'authorization_code':
          tokens = await handleAuthorizationCodeGrant(req, requestLogger);
          break;
        case 'refresh_token':
          tokens = await handleRefreshTokenGrant(req, requestLogger);
          break;
        case 'urn:ietf:params:oauth:grant-type:token-exchange':
          tokens = await handleTokenExchangeGrant(req, requestLogger);
          break;
        default:
          throw new Error(`Unsupported grant type: ${grantType}`);
      }

      // Log successful response
      requestLogger.info(
        {
          action: 'outbound',
          actionDescription: 'OAuth token exchange successful'
        },
        {
          status: 200,
          tokens: tokens
        },
        [
          { field: 'tokens.access_token', type: MaskingType.partial },
          { field: 'tokens.refresh_token', type: MaskingType.partial }
        ]
      );

      // Log summary
      const duration = Date.now() - startTime;
      requestLogger.summary(200, 'success', duration);

      res.json(tokens);

    } catch (error: any) {
      const duration = Date.now() - startTime;
      const statusCode = error.statusCode || 400;

      // Log error details
      requestLogger.error(
        {
          action: 'outbound',
          actionDescription: 'OAuth token exchange failed'
        },
        {
          error: error.message,
          code: error.code || 'UNKNOWN_ERROR',
          statusCode,
          stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
        }
      );

      // Log error summary
      requestLogger.summary(statusCode, 'error', duration, error.message);

      res.status(statusCode).json({
        error: error.code || 'invalid_request',
        error_description: error.message
      });
    }
  });

  return router;
}

// Authorization Code Grant Handler with detailed logging
async function handleAuthorizationCodeGrant(req: express.Request, logger: any) {
  const { code, client_id, redirect_uri } = req.body;

  // Validate authorization code with DB logging
  logger
    .setDependencyMetadata({
      dependency: 'authorization_codes',
      responseTime: 0,
      resultCode: '20000'
    })
    .debug(
      {
        action: 'db.request',
        actionDescription: 'Validate authorization code'
      },
      {
        code: code,
        client_id: client_id,
        redirect_uri: redirect_uri
      },
      [
        { field: 'code', type: MaskingType.partial }
      ]
    );

  // Simulate DB operation
  const dbStartTime = Date.now();
  await new Promise(resolve => setTimeout(resolve, 15)); // Simulate DB delay
  const dbDuration = Date.now() - dbStartTime;

  logger
    .update('responseTime', dbDuration)
    .debug(
      {
        action: 'db.response',
        actionDescription: 'Authorization code validated'
      },
      {
        userId: 'user-123',
        scopes: ['read', 'write'],
        expiresAt: new Date(Date.now() + 600000).toISOString()
      }
    );

  // Generate tokens with logging
  logger.debug(
    {
      action: 'db.request',
      actionDescription: 'Generate access and refresh tokens'
    },
    {
      userId: 'user-123',
      client_id: client_id,
      scopes: ['read', 'write']
    }
  );

  return {
    access_token: 'at_' + Math.random().toString(36).substr(2, 40),
    refresh_token: 'rt_' + Math.random().toString(36).substr(2, 40),
    token_type: 'Bearer',
    expires_in: 3600,
    scope: 'read write'
  };
}

// Refresh Token Grant Handler
async function handleRefreshTokenGrant(req: express.Request, logger: any) {
  const { refresh_token, client_id } = req.body;

  logger
    .setDependencyMetadata({
      dependency: 'refresh_tokens',
      responseTime: 0,
      resultCode: '20000'
    })
    .debug(
      {
        action: 'db.request',
        actionDescription: 'Validate refresh token'
      },
      {
        refresh_token: refresh_token,
        client_id: client_id
      },
      [
        { field: 'refresh_token', type: MaskingType.partial }
      ]
    );

  // Simulate refresh token validation
  const dbStartTime = Date.now();
  await new Promise(resolve => setTimeout(resolve, 8));
  const dbDuration = Date.now() - dbStartTime;

  logger
    .update('responseTime', dbDuration)
    .debug(
      {
        action: 'db.response',
        actionDescription: 'Refresh token validated'
      },
      {
        userId: 'user-123',
        originalScopes: ['read', 'write']
      }
    );

  return {
    access_token: 'at_' + Math.random().toString(36).substr(2, 40),
    refresh_token: 'rt_' + Math.random().toString(36).substr(2, 40),
    token_type: 'Bearer',
    expires_in: 3600,
    scope: 'read write'
  };
}

// Token Exchange Grant Handler (RFC 8693)
async function handleTokenExchangeGrant(req: express.Request, logger: any) {
  const { 
    subject_token, 
    subject_token_type, 
    audience, 
    resource,
    requested_token_type 
  } = req.body;

  logger
    .setDependencyMetadata({
      dependency: 'token_validation',
      responseTime: 0,
      resultCode: '20000'
    })
    .debug(
      {
        action: 'db.request',
        actionDescription: 'Token exchange validation'
      },
      {
        subject_token: subject_token,
        subject_token_type: subject_token_type,
        audience: audience,
        resource: resource,
        requested_token_type: requested_token_type
      },
      [
        { field: 'subject_token', type: MaskingType.partial }
      ]
    );

  // Simulate token exchange validation
  const dbStartTime = Date.now();
  await new Promise(resolve => setTimeout(resolve, 12));
  const dbDuration = Date.now() - dbStartTime;

  logger
    .update('responseTime', dbDuration)
    .debug(
      {
        action: 'db.response',
        actionDescription: 'Token exchange completed'
      },
      {
        exchangedFor: audience || resource,
        tokenType: requested_token_type || 'urn:ietf:params:oauth:token-type:access_token'
      }
    );

  return {
    access_token: 'at_exchanged_' + Math.random().toString(36).substr(2, 35),
    issued_token_type: requested_token_type || 'urn:ietf:params:oauth:token-type:access_token',
    token_type: 'Bearer',
    expires_in: 1800,
    scope: 'read'
  };
}

// UserInfo Endpoint with performance logging
export function createUserInfoEndpointWithLogging() {
  const router = express.Router();

  router.get('/userinfo', async (req, res) => {
    const startTime = Date.now();
    const transactionId = `tx-userinfo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const requestLogger = logger
      .setContext({
        transactionId,
        recordName: 'oauth-userinfo',
        endpoint: '/userinfo'
      });

    try {
      const authHeader = req.get('Authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new Error('Missing or invalid authorization header');
      }

      const accessToken = authHeader.substring(7);

      // Log incoming request
      requestLogger.info(
        {
          action: 'inbound',
          actionDescription: 'UserInfo request'
        },
        {
          method: req.method,
          authorization: authHeader
        },
        [
          { field: 'authorization', type: MaskingType.partial }
        ]
      );

      // Validate access token
      requestLogger
        .setDependencyMetadata({
          dependency: 'access_tokens',
          responseTime: 0,
          resultCode: '20000'
        })
        .debug(
          {
            action: 'db.request',
            actionDescription: 'Validate access token'
          },
          {
            token: accessToken
          },
          [
            { field: 'token', type: MaskingType.partial }
          ]
        );

      // Simulate token validation
      const tokenValidationStart = Date.now();
      await new Promise(resolve => setTimeout(resolve, 10));
      const tokenValidationDuration = Date.now() - tokenValidationStart;

      // Fetch user information
      requestLogger
        .update('dependency', 'users')
        .update('responseTime', tokenValidationDuration)
        .debug(
          {
            action: 'db.request',
            actionDescription: 'Fetch user information'
          },
          {
            userId: 'user-123',
            scopes: ['openid', 'profile', 'email']
          }
        );

      const userInfo = {
        sub: 'user-123',
        name: 'John Doe',
        email: 'john.doe@example.com',
        picture: 'https://example.com/avatar/123.jpg',
        preferred_username: 'johndoe',
        email_verified: true
      };

      // Log successful response
      requestLogger.info(
        {
          action: 'outbound',
          actionDescription: 'UserInfo response'
        },
        userInfo,
        [
          { field: 'email', type: MaskingType.email },
          { field: 'name', type: MaskingType.lastname }
        ]
      );

      const duration = Date.now() - startTime;
      requestLogger.summary(200, 'success', duration);

      res.json(userInfo);

    } catch (error: any) {
      const duration = Date.now() - startTime;
      const statusCode = error.statusCode || 401;

      requestLogger.error(
        {
          action: 'outbound',
          actionDescription: 'UserInfo request failed'
        },
        {
          error: error.message,
          statusCode
        }
      );

      requestLogger.summary(statusCode, 'error', duration, error.message);

      res.status(statusCode).json({
        error: 'invalid_token',
        error_description: 'The access token is invalid or expired'
      });
    }
  });

  return router;
}

// Graceful shutdown handler for logger cleanup
export function setupGracefulShutdown() {
  const cleanup = () => {
    console.log('Shutting down gracefully...');
    logger.flush();
    logger.close();
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('SIGUSR2', cleanup); // nodemon restart
}

export default {
  createTokenEndpointWithLogging,
  createUserInfoEndpointWithLogging,
  setupGracefulShutdown
};