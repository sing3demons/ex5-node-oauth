import { Request, Response, NextFunction } from 'express';
import { isUuidV4 } from '../utils/ids.js';

export interface Correlation {
  sessionId: string;
  transactionId: string;
}

declare global {
  namespace Express {
    interface Request {
      correlation?: Correlation;
    }
  }
}

export function requireCorrelationHeaders(req: Request, res: Response, next: NextFunction) {
  const sessionId = req.header('x-session-id');
  const transactionId = req.header('x-transaction-id');

  if (!sessionId || !transactionId) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'Missing X-Session-Id or X-Transaction-Id headers'
    });
  }

  if (!isUuidV4(sessionId) || !isUuidV4(transactionId)) {
    return res.status(400).json({
      error: 'invalid_request',
      error_description: 'Correlation headers must be UUID v4'
    });
  }

  req.correlation = { sessionId, transactionId };
  next();
}
