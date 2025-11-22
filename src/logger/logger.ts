import StructuredLogger, { ActionInfo, DependencyMetadata, ILogger, LogContext, LoggerConfig, MaskingRule } from "../utils/structuredLogger";

export default class Logger implements ILogger {
    private logger: StructuredLogger;

    constructor(service?: string | undefined, context?: LogContext, config?: Partial<LoggerConfig>) {
        this.logger = new StructuredLogger(service, context, config);
    }

    // update(key: string, value: unknown): this;
    update(key: string, value: unknown): this {
        this.logger.update(key, value);
        return this;
    }

    setContext(context: Partial<LogContext>): this {
        this.logger.setContext(context);
        return this;
    }

    setDependencyMetadata(metadata: DependencyMetadata): this {
        this.logger.setDependencyMetadata(metadata);
        return this;
    }

    // Detail logs
    info(actionInfo: ActionInfo, data: any, maskingRules?: MaskingRule[]): this {
        this.logger.info(actionInfo, data, maskingRules);
        return this;
    }

    debug(actionInfo: ActionInfo, data: Record<string, unknown>, maskingRules?: MaskingRule[]): this {
        this.logger.debug(actionInfo, data, maskingRules);
        return this;
    }

    warn(actionInfo: ActionInfo, data: Record<string, unknown>, maskingRules?: MaskingRule[]): this {
        this.logger.warn(actionInfo, data, maskingRules);
        return this;
    }

    error(actionInfo: ActionInfo, data: Record<string, unknown>, maskingRules?: MaskingRule[]): this {
        this.logger.error(actionInfo, data, maskingRules);
        return this;
    }

    // Summary log (one per transaction)
    summary(status: number | string, result: 'success' | 'error', durMs?: number, reason?: string): this {
        this.logger.summary(status, result, durMs, reason);
        return this;
    }

    // Convenience methods
    flushError(reason?: string, status?: number | string, durMs?: number): this {
        this.logger.flushError(reason, status, durMs);
        return this;
    }
    flush(): void;
    flush(durMs: number): this;
    flush(status: string | number, durMs?: number): this;
    flush(arg1?: number | string, arg2?: number): void | this {
        if (arg1 === undefined && arg2 === undefined) {
            this.logger.flush();
            return;
        }
        this.logger.flush(arg1 as any, arg2);
        return this;
    }

    // Lifecycle
    close(): void {
        this.logger.close();
    }
}