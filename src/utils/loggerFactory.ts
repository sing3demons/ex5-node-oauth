import StructuredLogger, { LogDestination, LoggerConfig } from './structuredLogger.js';
import { fileURLToPath } from 'url';
import { dirname, join, isAbsolute } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function parseBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true' || value === '1';
  return fallback;
}

function parseNumber(value: unknown, fallback: number): number {
  const n = typeof value === 'string' ? Number(value) : (typeof value === 'number' ? value : NaN);
  return Number.isFinite(n) ? n : fallback;
}

function toDestination(value?: string): LogDestination | undefined {
  switch ((value || '').toLowerCase()) {
    case 'console':
      return LogDestination.console;
    case 'file':
      return LogDestination.file;
    case 'both':
      return LogDestination.both;
    default:
      return undefined;
  }
}

function resolvePath(p?: string): string | undefined {
  if (!p) return undefined;
  // Allow relative paths resolved from project root utils folder
  return isAbsolute(p) ? p : join(__dirname, '../../', p);
}

export function createLoggerFromEnv(service: string = 'oauth-service') {
  const env = process.env;

  // Global/defaults
  const destination = toDestination(env.LOG_DEST) ?? LogDestination.console;
  const enableAsync = parseBool(env.LOG_ASYNC, true);
  const bufferSize = parseNumber(env.LOG_BUFFER_SIZE, 100);
  const flushInterval = parseNumber(env.LOG_FLUSH_INTERVAL, 5000);
  const rotateSize = parseNumber(env.LOG_ROTATE_SIZE, 10 * 1024 * 1024);
  const maxFiles = parseNumber(env.LOG_MAX_FILES, 5);
  const separateFiles = parseBool(env.LOG_SEPARATE_FILES, false);

  // File paths
  const filePath = resolvePath(env.LOG_FILE);
  const detailFilePath = resolvePath(env.LOG_DETAIL_FILE) || filePath || resolvePath('logs/detail.log');
  const summaryFilePath = resolvePath(env.LOG_SUMMARY_FILE) || filePath || resolvePath('logs/summary.log');

  // Per-type destination overrides
  const detailDestination = toDestination(env.LOG_DETAIL_DEST);
  const summaryDestination = toDestination(env.LOG_SUMMARY_DEST);

  // Date-based naming (optional)
  const detailDirname = env.LOG_DETAIL_DIRNAME ? resolvePath(env.LOG_DETAIL_DIRNAME) : undefined;
  const detailFilename = env.LOG_DETAIL_FILENAME as string | undefined;
  const detailDatePattern = env.LOG_DETAIL_DATE_PATTERN as string | undefined;
  const detailExtension = (env.LOG_DETAIL_EXTENSION as string | undefined) || undefined;

  const summaryDirname = env.LOG_SUMMARY_DIRNAME ? resolvePath(env.LOG_SUMMARY_DIRNAME) : undefined;
  const summaryFilename = env.LOG_SUMMARY_FILENAME as string | undefined;
  const summaryDatePattern = env.LOG_SUMMARY_DATE_PATTERN as string | undefined;
  const summaryExtension = (env.LOG_SUMMARY_EXTENSION as string | undefined) || undefined;

  const config: Partial<LoggerConfig> = {
    destination,
    detailDestination,
    summaryDestination,
    filePath,
    detailFilePath,
    summaryFilePath,
    detailDirname,
    detailFilename,
    detailDatePattern,
    detailExtension,
    summaryDirname,
    summaryFilename,
    summaryDatePattern,
    summaryExtension,
    enableAsync,
    bufferSize,
    flushInterval,
    rotateSize,
    maxFiles,
    separateFiles
  };

  return new StructuredLogger(service, {}, config);
}

/**
 * Create a logger using application's config object (e.g., from src/config/env.ts)
 * If config.logging is present, it will be used; otherwise falls back to env vars.
 */
export function createLoggerFromAppConfig(appConfig: any, service: string = 'oauth-service') {
  const logging = appConfig?.logging;
  if (!logging) {
    return createLoggerFromEnv(service);
  }

  const config: Partial<LoggerConfig> = {
    destination: toDestination(logging.destination) ?? LogDestination.console,
    detailDestination: toDestination(logging.detailDestination),
    summaryDestination: toDestination(logging.summaryDestination),
    filePath: resolvePath(logging.filePath),
    detailFilePath: resolvePath(logging.detailFilePath),
    summaryFilePath: resolvePath(logging.summaryFilePath),
    detailDirname: resolvePath(logging.detailDirname),
    detailFilename: logging.detailFilename,
    detailDatePattern: logging.detailDatePattern,
    detailExtension: logging.detailExtension,
    summaryDirname: resolvePath(logging.summaryDirname),
    summaryFilename: logging.summaryFilename,
    summaryDatePattern: logging.summaryDatePattern,
    summaryExtension: logging.summaryExtension,
    enableAsync: typeof logging.enableAsync === 'boolean' ? logging.enableAsync : true,
    bufferSize: typeof logging.bufferSize === 'number' ? logging.bufferSize : 100,
    flushInterval: typeof logging.flushInterval === 'number' ? logging.flushInterval : 5000,
    rotateSize: typeof logging.rotateSize === 'number' ? logging.rotateSize : 10 * 1024 * 1024,
    maxFiles: typeof logging.maxFiles === 'number' ? logging.maxFiles : 5,
    separateFiles: typeof logging.separateFiles === 'boolean' ? logging.separateFiles : false
  };

  return new StructuredLogger(service, {}, config);
}

export default { createLoggerFromEnv, createLoggerFromAppConfig };
