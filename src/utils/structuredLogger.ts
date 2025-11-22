type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';
type LogType = 'summary' | 'detail';
type DetailAction = 'inbound' | 'outbound' | 'db.request' | 'db.response';

enum MaskingType {
  full = 'full',           // [REDACTED]
  partial = 'partial',     // a***e
  lastname = 'lastname',   // John D**
  email = 'email',         // a***@example.com
  none = 'none'
}

enum LogDestination {
  console = 'console',
  file = 'file',
  both = 'both'
}

interface LoggerConfig {
  destination: LogDestination;
  // Optional per-type destinations override the global destination
  detailDestination?: LogDestination;
  summaryDestination?: LogDestination;
  filePath?: string;           // Path for detail logs (backward compatibility)
  detailFilePath?: string;     // Path for detail logs
  summaryFilePath?: string;    // Path for summary logs
  // Date-based naming (per-type)
  detailDirname?: string;      // Directory for detail logs when using date-based naming
  detailFilename?: string;     // Filename template, supports %DATE%
  detailDatePattern?: string;  // e.g., 'YYYY-MM-DD-HH'
  detailExtension?: string;    // e.g., '.log'
  summaryDirname?: string;     // Directory for summary logs when using date-based naming
  summaryFilename?: string;    // Filename template, supports %DATE%
  summaryDatePattern?: string; // e.g., 'YYYY-MM-DD-HH'
  summaryExtension?: string;   // e.g., '.log'
  enableAsync?: boolean;       // Async file writing for performance
  bufferSize?: number;         // Buffer size for batched writing
  flushInterval?: number;      // Auto-flush interval in ms
  rotateSize?: number;         // File rotation size in bytes
  maxFiles?: number;           // Maximum number of rotated files
  separateFiles?: boolean;     // Enable separate files for detail/summary
}

interface MaskingRule {
  field: string;           // path ใช้ dot notation เช่น "body.password", "result.*.username"
  type: MaskingType;
  isArray?: boolean;       // true เมื่อต้องการ mask array elements
}

interface ActionInfo {
  action: string;
  actionDescription: string;
  subAction?: string;
}
export class LogAction{
    static INBOUND(desc :string, subAction?: string): ActionInfo {
        return {
            action: 'inbound',
            actionDescription: desc,
            subAction: subAction
        };
    }
    static OUTBOUND(desc :string, subAction?: string): ActionInfo {
        return {
            action: 'outbound',
            actionDescription: desc,
            subAction: subAction
        };
    }

    static DB_REQUEST(desc :string, subAction?: string): ActionInfo {
        return {
            action: 'db.request',
            actionDescription: desc,
            subAction: subAction
        };
    }
    static DB_RESPONSE(desc :string, subAction?: string): ActionInfo {
        return {
            action: 'db.response',
            actionDescription: desc,
            subAction: subAction
        };
    }
}

interface LogContext {
  transactionId?: string;
  sessionId?: string;
  recordName?: string;
  service?: string;
  [key: string]: unknown; // Allow custom fields
}

interface DependencyMetadata {
  dependency?: string;     // ชื่อ dependency เช่น collection name, service name
  responseTime?: number;   // response time ในหน่วย ms
  resultCode?: string;     // result code เช่น '20000', '40400'
}

/**
 * Public logger interface for DI and easier testing.
 * Use this interface instead of the concrete class where possible.
 */
interface ILogger {
  // Context and metadata
  update(key: string, value: unknown): this;
  setContext(context: Partial<LogContext>): this;
  setDependencyMetadata(metadata: DependencyMetadata): this;

  // Detail logs
  info(actionInfo: ActionInfo, data: any, maskingRules?: MaskingRule[]): this;
  debug(actionInfo: ActionInfo, data: any, maskingRules?: MaskingRule[]): this;
  warn(actionInfo: ActionInfo, data: any, maskingRules?: MaskingRule[]): this;
  error(actionInfo: ActionInfo, data: any, maskingRules?: MaskingRule[]): this;

  // Summary log (one per transaction)
  summary(status: number | string, result: 'success' | 'error', durMs?: number, reason?: string): this;

  // Convenience methods
  flush(): void;
  flush(durMs: number): this;
  flush(status: number | string, durMs?: number): this;
  flushError(reason?: string, status?: number | string, durMs?: number): this;

  // Lifecycle
  close(): void;
}

class StructuredLogger implements ILogger {
  private static cachedServiceName?: string;
  private static cachedVersion?: string;
  
  private service: string;
  private version: string;
  private context: LogContext;
  private dependencyMetadata: DependencyMetadata = {};
  private config: LoggerConfig;
  private detailBuffer: string[] = [];
  private summaryBuffer: string[] = [];
  private flushTimer?: NodeJS.Timeout;
  // Track last transaction id that emitted a summary to enforce one-summary-per-transaction
  private lastSummaryTxId?: string;
  // Track start time per transaction to auto-calc duration
  private txStartById: Map<string, number> = new Map();

  constructor(service?: string, context: LogContext = {}, config?: Partial<LoggerConfig>) {
    this.service = service || StructuredLogger.getDefaultServiceName();
    this.version = StructuredLogger.getDefaultVersion();
    this.context = context;
    this.config = {
      destination: LogDestination.console,
      enableAsync: true,
      bufferSize: 100,
      flushInterval: 5000,
      rotateSize: 10 * 1024 * 1024, // 10MB
      maxFiles: 5,
      separateFiles: false,
      ...config
    };

    // Validate separate files configuration
    if (this.config.separateFiles) {
      const hasDetailTarget = !!this.config.detailFilePath || !!(this.config.detailDirname && this.config.detailFilename);
      const hasSummaryTarget = !!this.config.summaryFilePath || !!(this.config.summaryDirname && this.config.summaryFilename);
      if (!hasDetailTarget || !hasSummaryTarget) {
        // Keep error message backward compatible with existing tests
        throw new Error('detailFilePath and summaryFilePath are required when separateFiles is true');
      }
    }

    // Setup file paths - backward compatibility
    if (this.config.filePath && !this.config.detailFilePath && !this.config.summaryFilePath) {
      this.config.detailFilePath = this.config.filePath;
      this.config.summaryFilePath = this.config.filePath;
    }

    // Setup auto-flush timer for file logging
    if (this.config.destination !== LogDestination.console && this.config.enableAsync) {
      this.setupAutoFlush();
    }

    // Handle process cleanup
    this.setupProcessHandlers();
  }

  /** Get default service name from package.json if available (cached after first read) */
  private static getDefaultServiceName(): string {
    if (StructuredLogger.cachedServiceName !== undefined) {
      return StructuredLogger.cachedServiceName;
    }

    let serviceName = 'oauth-service';
    
    try {
      const fs = require('fs');
      const path = require('path');
      // Try to find package.json by walking up from this file
      let currentDir = __dirname;
      for (let i = 0; i < 5; i++) {
        const pkgPath = path.join(currentDir, 'package.json');
        if (fs.existsSync(pkgPath)) {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
          serviceName = pkg.name || 'oauth-service';
          // Cache version while we're at it
          StructuredLogger.cachedVersion = pkg.version || 'unknown';
          break;
        }
        currentDir = path.dirname(currentDir);
      }
    } catch {
      // Fallback if package.json not found or error reading
    }
    
    StructuredLogger.cachedServiceName = serviceName;
    return serviceName;
  }

  /** Get default version from package.json if available (cached after first read) */
  private static getDefaultVersion(): string {
    if (StructuredLogger.cachedVersion !== undefined) {
      return StructuredLogger.cachedVersion;
    }

    // Trigger service name loading if not done yet, which also loads version
    StructuredLogger.getDefaultServiceName();
    
    return StructuredLogger.cachedVersion || 'unknown';
  }

  /**
   * Update a specific field in context or dependency metadata
   */
  update(key: string, value: unknown): this {
    // Check if key belongs to dependency metadata fields
    if (['dependency', 'responseTime', 'resultCode'].includes(key)) {
      this.dependencyMetadata = { ...this.dependencyMetadata, [key]: value };
    }
    // Otherwise, add to context
    else {
      this.context = { ...this.context, [key]: value };
    }
    
    return this;
  }

  /**
   * Set context for subsequent logs
   */
  setContext(context: Partial<LogContext>): this {
    this.context = { ...this.context, ...context };
    // Initialize start time for new transaction if provided
    const tx = this.getCurrentTxKey();
    if (!this.txStartById.has(tx)) {
      this.txStartById.set(tx, Date.now());
      // Re-initialize timer if it was cleared after previous summary
      this.reinitializeTimerIfNeeded();
    }
    return this;
  }

  /**
   * Set dependency metadata for next log entry
   */
  setDependencyMetadata(metadata: DependencyMetadata): this {
    this.dependencyMetadata = { ...metadata };
    return this;
  }

  /**
   * Log detail with info level
   */
  info(
    actionInfo: ActionInfo,
    data: Record<string, unknown>,
    maskingRules?: MaskingRule[]
  ): this {
    // Ensure start time exists for current transaction
    this.ensureStartForCurrentTx();
    const message = this.buildMessage(data, maskingRules);
    this.writeLog('info', 'detail', actionInfo, message);
    return this;
  }

  /**
   * Log detail with debug level
   */
  debug(
    actionInfo: ActionInfo,
    data: Record<string, unknown>,
    maskingRules?: MaskingRule[]
  ): this {
    this.ensureStartForCurrentTx();
    const message = this.buildMessage(data, maskingRules);
    this.writeLog('debug', 'detail', actionInfo, message);
    return this;
  }

  /**
   * Log detail with warn level
   */
  warn(
    actionInfo: ActionInfo,
    data: Record<string, unknown>,
    maskingRules?: MaskingRule[]
  ): this {
    this.ensureStartForCurrentTx();
    const message = this.buildMessage(data, maskingRules);
    this.writeLog('warn', 'detail', actionInfo, message);
    return this;
  }

  /**
   * Log detail with error level
   */
  error(
    actionInfo: ActionInfo,
    data: Record<string, unknown>,
    maskingRules?: MaskingRule[]
  ): this {
    this.ensureStartForCurrentTx();
    const message = this.buildMessage(data, maskingRules);
    this.writeLog('error', 'detail', actionInfo, message);
    return this;
  }

  /**
   * Log summary
   */
  summary(status: number | string, result: 'success' | 'error', durMs?: number, reason?: string): this {
    // Enforce one summary per transaction id
    const currentTx = this.context.transactionId || this.context.recordName || 'default';
    if (this.lastSummaryTxId === currentTx) {
      // Ignore duplicate summaries for the same transaction to make usage safe
      return this;
    }

    // Auto duration if not provided
    if (durMs === undefined) {
      const start = this.txStartById.get(currentTx);
      if (start !== undefined) {
        durMs = Math.max(0, Date.now() - start);
      }
    }

    const log = {
      timestamp: new Date().toISOString(),
      level: result === 'error' ? 'warn' : 'info',
      type: 'summary' as LogType,
      service: this.context.service || this.service,
      version: this.version,
      transactionId: this.context.transactionId,
      sessionId: this.context.sessionId,
      recordName: this.context.recordName,
      status,
      result,
      ...(reason && { reason }),
      ...(durMs !== undefined && { durMs }),
      ...this.getCustomFields()
    };

    this.write(log);
    // Mark this transaction summarized and cleanup resources
    this.lastSummaryTxId = currentTx;
    // Remove start mark for this transaction to avoid memory growth
    this.txStartById.delete(currentTx);
    this.cleanupAfterSummary();
    return this;
  }

  /** Get current transaction key (transactionId | recordName | default) */
  private getCurrentTxKey(): string {
    return this.context.transactionId || this.context.recordName || 'default';
  }

  /** Ensure we have a start timestamp for the current transaction */
  private ensureStartForCurrentTx(): void {
    const tx = this.getCurrentTxKey();
    if (!this.txStartById.has(tx)) {
      this.txStartById.set(tx, Date.now());
    }
  }

  /**
   * Convenience: End successfully and write a summary once, then flush resources immediately.
   * Overloaded with existing flush(): if called without args, it behaves as buffer flush only.
   */
  public flush(): void;
  public flush(durMs: number): this;
  public flush(status: number | string, durMs?: number): this;
  public flush(a?: number | string, b?: number): this | void {
    // No-arg: keep original behavior (manual buffer flush)
    if (a === undefined && b === undefined) {
      this.flushBuffer();
      return;
    }

    // With args: treat as success summary and cleanup
    let status: number | string = 200;
    let durMs: number | undefined = undefined;

    if (typeof a === 'number' && b === undefined) {
      durMs = a; // only duration provided
    } else if (a !== undefined && b !== undefined) {
      status = a;
      durMs = b;
    } else if (a !== undefined && b === undefined) {
      status = a;
    }

    this.summary(status, 'success', durMs);
    return this;
  }

  /**
   * Convenience: End with error summary once and flush resources immediately.
   */
  public flushError(reason?: string, status: number | string = 400, durMs?: number): this {
    this.summary(status, 'error', durMs, reason);
    return this;
  }

  /**
   * Write log entry for detail logs
   */
  private writeLog(level: LogLevel, type: LogType, actionInfo: ActionInfo, message: string): void {
    const log = {
      timestamp: new Date().toISOString(),
      level,
      type,
      service: this.context.service || this.service,
      version: this.version,
      transactionId: this.context.transactionId,
      sessionId: this.context.sessionId,
      recordName: this.context.recordName,
      action: actionInfo.action,
      actionDescription: actionInfo.actionDescription,
      subAction: actionInfo.subAction || '',
      message,
      ...this.getDependencyFields(),
      ...this.getCustomFields()
    };

    this.write(log);
    this.clearDependencyMetadata();
  }

  /**
   * Get dependency fields from metadata
   */
  private getDependencyFields(): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    
    if (this.dependencyMetadata.dependency) {
      fields.dependency = this.dependencyMetadata.dependency;
    }
    if (this.dependencyMetadata.responseTime !== undefined) {
      fields.responseTime = this.dependencyMetadata.responseTime;
    }
    if (this.dependencyMetadata.resultCode) {
      fields.resultCode = this.dependencyMetadata.resultCode;
    }

    return fields;
  }

  /**
   * Get custom fields from context (excluding standard fields)
   */
  private getCustomFields(): Record<string, unknown> {
    const standardFields = ['service', 'transactionId', 'sessionId', 'recordName'];
    const customFields: Record<string, unknown> = {};
    
    for (const [key, value] of Object.entries(this.context)) {
      if (!standardFields.includes(key) && value !== undefined) {
        customFields[key] = value;
      }
    }

    return customFields;
  }

  /**
   * Clear dependency metadata after use
   */
  private clearDependencyMetadata(): void {
    this.dependencyMetadata = {};
  }

  /**
   * Cleanup resources after summary: flush buffers, clear metadata, and stop timers.
   */
  private cleanupAfterSummary(): void {
    // Immediate flush of any pending buffered logs
    this.flushBuffer();
    // Clear per-log-entry dependency metadata to avoid leakage
    this.clearDependencyMetadata();
    // Stop auto-flush timer to prevent memory leaks
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
  }

  /**
   * Re-initialize timer after cleanup if async file logging is enabled
   */
  private reinitializeTimerIfNeeded(): void {
    if (this.config.destination !== LogDestination.console && this.config.enableAsync && !this.flushTimer) {
      this.setupAutoFlush();
    }
  }

  /**
   * Build message from data with masking applied
   */
  private buildMessage(data: any, maskingRules?: MaskingRule[]): string {
    // Deep clone data to avoid mutation
    const clonedData = this.deepClone(data);

    // Apply masking rules
    if (maskingRules && maskingRules.length > 0) {
      for (const rule of maskingRules) {
        this.applyMaskingRule(clonedData, rule);
      }
    }

    // Convert to string representation
    return JSON.stringify(clonedData);
  }

  /**
   * Deep clone object
   */
  private deepClone(obj: any): any {
    if (obj === null || typeof obj !== 'object') return obj;
    if (obj instanceof Date) return new Date(obj.getTime());
    if (Array.isArray(obj)) return obj.map(item => this.deepClone(item));
    
    const cloned: any = {};
    for (const key in obj) {
      if (obj.hasOwnProperty(key)) {
        cloned[key] = this.deepClone(obj[key]);
      }
    }
    return cloned;
  }

  /**
   * Apply masking rule to data using field path (supports array with *)
   */
  private applyMaskingRule(data: Record<string, unknown>, rule: MaskingRule): void {
    const keys = rule.field.split('.');
    
    if (rule.isArray && keys.includes('*')) {
      this.applyArrayMaskingRule(data, keys, rule.type);
    } else {
      this.applySimpleMaskingRule(data, keys, rule.type);
    }
  }

  /**
   * Apply masking rule for array fields (with * wildcard)
   */
  private applyArrayMaskingRule(data: any, keys: string[], maskingType: MaskingType): void {
    let current = data;
    const starIndex = keys.indexOf('*');
    
    // Navigate to array
    for (let i = 0; i < starIndex; i++) {
      if (current[keys[i]] === undefined) {
        return; // Path doesn't exist
      }
      current = current[keys[i]];
    }

    // Apply to each array element
    if (Array.isArray(current)) {
      const remainingKeys = keys.slice(starIndex + 1);
      
      for (const item of current) {
        if (remainingKeys.length === 0) {
          // Direct array element - skip for now as we don't mask primitives directly
          continue;
        } else {
          // Navigate deeper in array element
          this.applySimpleMaskingRule(item, remainingKeys, maskingType);
        }
      }
    }
  }

  /**
   * Apply masking rule for simple field path
   */
  private applySimpleMaskingRule(data: any, keys: string[], maskingType: MaskingType): void {
    let current = data;

    // Navigate to the field
    for (let i = 0; i < keys.length - 1; i++) {
      if (current[keys[i]] === undefined) {
        return; // Path doesn't exist
      }
      current = current[keys[i]];
    }

    const lastKey = keys[keys.length - 1];
    if (current[lastKey] !== undefined) {
      current[lastKey] = this.maskValue(String(current[lastKey]), maskingType);
    }
  }

  /**
   * Mask value based on masking type
   */
  private maskValue(value: string, type: MaskingType): string {
    if (!value) return value;

    switch (type) {
      case MaskingType.full:
        return '[REDACTED]';

      case MaskingType.partial:
        if (value.length <= 2) return '****';
        return value[0] + '***' + value[value.length - 1];

      case MaskingType.lastname:
        const parts = value.split(' ');
        if (parts.length === 1) {
          return value[0] + '***';
        }
        const lastNameMasked = parts[parts.length - 1][0] + '**';
        parts[parts.length - 1] = lastNameMasked;
        return parts.join(' ');

      case MaskingType.email:
        const emailParts = value.split('@');
        if (emailParts.length !== 2) return '[INVALID_EMAIL]';
        const localPart = emailParts[0];
        if (localPart.length <= 2) {
          return '***@' + emailParts[1];
        }
        return localPart[0] + '***' + localPart[localPart.length - 1] + '@' + emailParts[1];

      case MaskingType.none:
      default:
        return value;
    }
  }

  /**
   * Setup auto-flush timer for batched file writing
   */
  private setupAutoFlush(): void {
    if (this.config.flushInterval && this.config.flushInterval > 0) {
      this.flushTimer = setInterval(() => {
        this.flushBuffer();
      }, this.config.flushInterval);
    }
  }

  /**
   * Setup process handlers for graceful shutdown
   */
  private setupProcessHandlers(): void {
    const cleanup = () => {
      this.flushBuffer();
      if (this.flushTimer) {
        clearInterval(this.flushTimer);
      }
    };

    // Only add listeners if not in test environment
    if (process.env.NODE_ENV !== 'test') {
      process.on('exit', cleanup);
      process.on('SIGINT', cleanup);
      process.on('SIGTERM', cleanup);
      process.on('uncaughtException', cleanup);
    }
  }

  /**
   * Flush buffers to appropriate files
   */
  private flushBuffer(): void {
    this.flushDetailBuffer();
    this.flushSummaryBuffer();
  }

  /**
   * Flush detail buffer to file
   */
  private flushDetailBuffer(): void {
    if (this.detailBuffer.length === 0) return;

    const content = this.detailBuffer.join('\n') + '\n';
    this.detailBuffer = [];

    const filePath = this.getFilePathForLogType('detail');
    if (filePath) {
      this.writeToFile(content, filePath, 'detail');
    }
  }

  /**
   * Flush summary buffer to file
   */
  private flushSummaryBuffer(): void {
    if (this.summaryBuffer.length === 0) return;

    const content = this.summaryBuffer.join('\n') + '\n';
    this.summaryBuffer = [];

    const filePath = this.getFilePathForLogType('summary');
    if (filePath) {
      this.writeToFile(content, filePath, 'summary');
    }
  }

  /**
   * Write content to file with rotation support
   */
  private async writeToFile(content: string, filePath?: string, logType?: 'detail' | 'summary'): Promise<void> {
    const targetPath = filePath || this.config.filePath;
    if (!targetPath) return;

    try {
      const fs = await import('fs');
      const path = await import('path');

      // Ensure directory exists
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      // Check file size for rotation
      if (fs.existsSync(targetPath)) {
        const stats = fs.statSync(targetPath);
        if (stats.size + Buffer.byteLength(content) > (this.config.rotateSize || 10485760)) {
          this.rotateLogFile(targetPath);
        }
      }

      // Write to file
      if (this.config.enableAsync) {
        fs.appendFile(targetPath, content, (err) => {
          if (err) {
            console.error(`Failed to write ${logType || 'log'} to file:`, err);
          }
        });
      } else {
        fs.appendFileSync(targetPath, content);
      }
    } catch (error) {
      console.error('Error writing to log file:', error);
    }
  }

  /**
   * Rotate log file when size limit is reached
   */
  private rotateLogFile(filePath?: string): void {
    const targetPath = filePath || this.config.filePath;
    if (!targetPath) return;

    try {
      const fs = require('fs');
      const path = require('path');

      const maxFiles = this.config.maxFiles || 5;
      const baseName = path.basename(targetPath, path.extname(targetPath));
      const extension = path.extname(targetPath);
      const dir = path.dirname(targetPath);

      // Rotate existing files
      for (let i = maxFiles - 1; i >= 1; i--) {
        const oldFile = path.join(dir, `${baseName}.${i}${extension}`);
        const newFile = path.join(dir, `${baseName}.${i + 1}${extension}`);
        
        if (fs.existsSync(oldFile)) {
          if (i === maxFiles - 1) {
            fs.unlinkSync(oldFile); // Remove oldest file
          } else {
            fs.renameSync(oldFile, newFile);
          }
        }
      }

      // Move current file to .1
      const rotatedFile = path.join(dir, `${baseName}.1${extension}`);
      if (fs.existsSync(targetPath)) {
        fs.renameSync(targetPath, rotatedFile);
      }
    } catch (error) {
      console.error('Error rotating log file:', error);
    }
  }

  /**
   * Write log with configurable destination and separate files
   */
  private write(log: Record<string, unknown>): void {
    // Remove undefined fields
    const cleaned = Object.fromEntries(
      Object.entries(log).filter(([_, v]) => v !== undefined)
    );
    const logLine = JSON.stringify(cleaned);
    const logType = log.type as 'detail' | 'summary';

    // Determine destination per log type with fallback to global destination
    const dest = logType === 'summary'
      ? (this.config.summaryDestination ?? this.config.destination)
      : (this.config.detailDestination ?? this.config.destination);

    switch (dest) {
      case LogDestination.console:
        console.log(logLine);
        break;

      case LogDestination.file:
        this.writeToBuffer(logLine, logType);
        break;

      case LogDestination.both:
        console.log(logLine);
        this.writeToBuffer(logLine, logType);
        break;
    }
  }

  /**
   * Write to appropriate buffer based on log type
   */
  private writeToBuffer(logLine: string, logType: 'detail' | 'summary'): void {
    if (this.config.enableAsync) {
      if (logType === 'summary') {
        this.summaryBuffer.push(logLine);
        if (this.summaryBuffer.length >= (this.config.bufferSize || 100)) {
          this.flushSummaryBuffer();
        }
      } else {
        this.detailBuffer.push(logLine);
        if (this.detailBuffer.length >= (this.config.bufferSize || 100)) {
          this.flushDetailBuffer();
        }
      }
    } else {
      // Synchronous writing
      const filePath = this.getFilePathForLogType(logType);
      if (filePath) {
        this.writeToFile(logLine + '\n', filePath, logType);
      }
    }
  }

  /**
   * Get appropriate file path for log type
   */
  private getFilePathForLogType(logType: 'detail' | 'summary'): string | undefined {
    // Date-based naming if dirname and filename are provided for the type
    if (logType === 'summary' && this.config.summaryDirname && this.config.summaryFilename) {
      const date = this.formatDate(new Date(), this.config.summaryDatePattern || 'YYYY-MM-DD');
      const base = this.config.summaryFilename.replace('%DATE%', date);
      const ext = this.config.summaryExtension ?? '.log';
      return this.joinPath(this.config.summaryDirname, base + ext);
    }

    if (logType === 'detail' && this.config.detailDirname && this.config.detailFilename) {
      const date = this.formatDate(new Date(), this.config.detailDatePattern || 'YYYY-MM-DD');
      const base = this.config.detailFilename.replace('%DATE%', date);
      const ext = this.config.detailExtension ?? '.log';
      return this.joinPath(this.config.detailDirname, base + ext);
    }

    // Fallback to existing path logic
    if (this.config.separateFiles) {
      return logType === 'summary' ? this.config.summaryFilePath : this.config.detailFilePath;
    } else {
      return this.config.detailFilePath || this.config.summaryFilePath || this.config.filePath;
    }
  }

  /** Simple date formatter supporting tokens: YYYY, MM, DD, HH, mm, ss */
  private formatDate(date: Date, pattern: string): string {
    const pad = (n: number) => (n < 10 ? '0' + n : '' + n);
    const YYYY = date.getFullYear();
    const MM = pad(date.getMonth() + 1);
    const DD = pad(date.getDate());
    const HH = pad(date.getHours());
    const mm = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    return pattern
      .replace(/YYYY/g, String(YYYY))
      .replace(/MM/g, MM)
      .replace(/DD/g, DD)
      .replace(/HH/g, HH)
      .replace(/mm/g, mm)
      .replace(/ss/g, ss);
  }

  /** Minimal path join that works cross-platform for our simple use */
  private joinPath(dirname: string, filename: string): string {
    if (!dirname) return filename;
    if (dirname.endsWith('/') || dirname.endsWith('\\')) return dirname + filename;
    return dirname + '/' + filename;
  }

  /**
   * Manually flush buffer (useful for immediate write)
   */
  // keep original flush() implementation signature available via overload above

  /**
   * Close logger and cleanup resources
   */
  public close(): void {
    this.flushBuffer();
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = undefined;
    }
  }
}

export { StructuredLogger, MaskingType, LogDestination };
export type { LoggerConfig, ILogger, LogContext, DependencyMetadata, ActionInfo, MaskingRule };
export default StructuredLogger;