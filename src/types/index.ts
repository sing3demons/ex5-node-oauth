import { ILogger } from '../utils/structuredLogger';
  
declare global {
  namespace Express {
    interface Request {
      logger: ILogger;
    }
  }
}