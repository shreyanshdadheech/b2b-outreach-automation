/**
 * Logger Utility
 * Simple logging with levels and file output
 */

const fs = require('fs');
const path = require('path');

// Log levels
const LOG_LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3
};

// Current log level from environment
const currentLevel = process.env.LOG_LEVEL
  ? LOG_LEVELS[process.env.LOG_LEVEL.toUpperCase()] || LOG_LEVELS.INFO
  : LOG_LEVELS.INFO;

// Log file path
const logDir = path.dirname(process.env.LOG_FILE || './logs/outreach.log');
const logFilePath = process.env.LOG_FILE || './logs/outreach.log';

// Ensure log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

/**
 * Format log message with timestamp
 */
function formatMessage(level, message, meta = {}) {
  const timestamp = new Date().toISOString();
  const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  return `[${timestamp}] [${level}] ${message}${metaStr}`;
}

/**
 * Write to log file
 */
function writeToFile(message) {
  try {
    fs.appendFileSync(logFilePath, message + '\n');
  } catch (error) {
    // Silently fail if file logging fails
  }
}

/**
 * Log a debug message
 */
function debug(message, meta = {}) {
  if (currentLevel <= LOG_LEVELS.DEBUG) {
    const msg = formatMessage('DEBUG', message, meta);
    console.debug(`\x1b[36m${msg}\x1b[0m`); // Cyan
    writeToFile(msg);
  }
}

/**
 * Log an info message
 */
function info(message, meta = {}) {
  if (currentLevel <= LOG_LEVELS.INFO) {
    const msg = formatMessage('INFO', message, meta);
    console.log(msg);
    writeToFile(msg);
  }
}

/**
 * Log a warning message
 */
function warn(message, meta = {}) {
  if (currentLevel <= LOG_LEVELS.WARN) {
    const msg = formatMessage('WARN', message, meta);
    console.warn(`\x1b[33m${msg}\x1b[0m`); // Yellow
    writeToFile(msg);
  }
}

/**
 * Log an error message
 */
function error(message, meta = {}) {
  if (currentLevel <= LOG_LEVELS.ERROR) {
    const msg = formatMessage('ERROR', message, meta);
    console.error(`\x1b[31m${msg}\x1b[0m`); // Red
    writeToFile(msg);
  }
}

/**
 * Log success message
 */
function success(message, meta = {}) {
  const msg = formatMessage('SUCCESS', message, meta);
  console.log(`\x1b[32m${msg}\x1b[0m`); // Green
  writeToFile(msg);
}

/**
 * Create a scoped logger with prefix
 */
function createScope(scope) {
  return {
    debug: (message, meta) => debug(`[${scope}] ${message}`, meta),
    info: (message, meta) => info(`[${scope}] ${message}`, meta),
    warn: (message, meta) => warn(`[${scope}] ${message}`, meta),
    error: (message, meta) => error(`[${scope}] ${message}`, meta),
    success: (message, meta) => success(`[${scope}] ${message}`, meta)
  };
}

/**
 * Clear log file
 */
function clearLogFile() {
  try {
    fs.writeFileSync(logFilePath, '');
  } catch (error) {
    console.error('Failed to clear log file:', error.message);
  }
}

/**
 * Get log file contents
 */
function getLogContents(lines = 100) {
  try {
    if (!fs.existsSync(logFilePath)) {
      return '';
    }

    const contents = fs.readFileSync(logFilePath, 'utf-8');
    const allLines = contents.split('\n');

    return allLines.slice(-lines).join('\n');
  } catch (error) {
    return `Error reading log file: ${error.message}`;
  }
}

module.exports = {
  debug,
  info,
  warn,
  error,
  success,
  createScope,
  clearLogFile,
  getLogContents,
  LOG_LEVELS
};
