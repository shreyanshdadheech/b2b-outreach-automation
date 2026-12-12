require('dotenv').config();
const runtimeConfig = require('../../runtime.config.json');
const { getCombinedStats } = require('../db/supabase');

/**
 * Scheduler Service
 * Manages time-based execution and target tracking for the scraping system
 */
class SchedulerService {
  constructor() {
    this.config = runtimeConfig;
    this.runHistory = {
      whatsapp: { count: 0, lastRun: null, insertions: 0 },
      email: { count: 0, lastRun: null, insertions: 0 },
      normal: { count: 0, lastRun: null, insertions: 0 }
    };
    this.dailyStats = {
      whatsapp: 0,
      email: 0,
      lastReset: this._getTodayResetTime()
    };
  }

  /**
   * Get today's reset time based on configured timezone
   */
  _getTodayResetTime() {
    const resetTime = this.config.targets.resetTime || '00:00';
    const [hours, minutes] = resetTime.split(':').map(Number);

    const now = new Date();
    const reset = new Date(now);
    reset.setHours(hours, minutes, 0, 0);

    // If reset time has passed today, use it; otherwise use yesterday's
    if (reset > now) {
      reset.setDate(reset.getDate() - 1);
    }

    return reset;
  }

  /**
   * Get current time in configured timezone
   */
  getCurrentTime(timezone = null) {
    const tz = timezone || this.config.general.timezone;
    return new Date().toLocaleString('en-US', { timeZone: tz });
  }

  /**
   * Parse time string (HH:MM) to minutes since midnight
   */
  _parseTimeToMinutes(timeStr) {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }

  /**
   * Get current time in minutes since midnight (in configured timezone)
   */
  _getCurrentMinutes() {
    const timeStr = new Date().toLocaleString('en-US', {
      timeZone: this.config.general.timezone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    });
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours * 60 + minutes;
  }

  /**
   * Check if current time is within scheduled windows for a mode
   */
  isInSchedule(mode) {
    const modeConfig = this.config.modes[mode];
    if (!modeConfig || !modeConfig.schedule || modeConfig.schedule.length === 0) {
      return true; // No schedule means always run
    }

    const currentMinutes = this._getCurrentMinutes();

    return modeConfig.schedule.some(window => {
      const start = this._parseTimeToMinutes(window.start);
      const end = this._parseTimeToMinutes(window.end);
      return currentMinutes >= start && currentMinutes <= end;
    });
  }

  /**
   * Check if mode should run based on all conditions
   */
  shouldRun(mode) {
    const modeConfig = this.config.modes[mode];

    // Check if mode is enabled
    if (!modeConfig || !modeConfig.enabled) {
      return { canRun: false, reason: `${mode} mode is disabled` };
    }

    // Check schedule
    if (!this.isInSchedule(mode)) {
      return { canRun: false, reason: `Outside scheduled hours for ${mode}` };
    }

    // Check max runs per day
    if (this.runHistory[mode].count >= modeConfig.maxRunsPerDay) {
      return { canRun: false, reason: `Max daily runs reached for ${mode}` };
    }

    // Check daily target if configured
    if (this.config.targets.stopWhenTargetReached) {
      const target = this.config.targets.dailyInsertionTarget[mode];
      if (target > 0 && this.dailyStats[mode] >= target) {
        return { canRun: false, reason: `Daily insertion target reached for ${mode}` };
      }
    }

    return { canRun: true, reason: 'All conditions met' };
  }

  /**
   * Check which modes should run right now
   */
  getActiveModes() {
    const activeModes = [];
    const modes = ['whatsapp', 'email', 'normal'];

    for (const mode of modes) {
      const check = this.shouldRun(mode);
      if (check.canRun) {
        activeModes.push(mode);
      } else {
        this.log(`Skipping ${mode}: ${check.reason}`, 'debug');
      }
    }

    return activeModes;
  }

  /**
   * Check if daily stats need reset
   */
  async checkAndResetDailyStats() {
    const now = new Date();
    const lastReset = new Date(this.dailyStats.lastReset);
    const resetHours = parseInt(this.config.targets.resetTime.split(':')[0]);

    // Check if we've passed the reset time
    const shouldReset = now.getDate() !== lastReset.getDate() ||
      now.getMonth() !== lastReset.getMonth() ||
      now.getFullYear() !== lastReset.getFullYear();

    if (shouldReset) {
      this.log('Resetting daily stats and run history');
      this.dailyStats = {
        whatsapp: 0,
        email: 0,
        lastReset: this._getTodayResetTime()
      };
      this.runHistory = {
        whatsapp: { count: 0, lastRun: null, insertions: 0 },
        email: { count: 0, lastRun: null, insertions: 0 },
        normal: { count: 0, lastRun: null, insertions: 0 }
      };
    }
  }

  /**
   * Record a run completion
   */
  recordRun(mode, insertionCount) {
    this.runHistory[mode].count += 1;
    this.runHistory[mode].lastRun = new Date().toISOString();
    this.runHistory[mode].insertions += insertionCount;
    this.dailyStats[mode] += insertionCount;

    this.log(`Recorded ${mode} run: ${insertionCount} insertions (daily total: ${this.dailyStats[mode]})`);
  }

  /**
   * Get sources to run for a specific mode
   */
  getSourcesForMode(mode, sourcesConfig) {
    const modeConfig = this.config.modes[mode];
    const sources = [];

    for (const [key, config] of Object.entries(sourcesConfig.sources)) {
      // Skip disabled sources
      if (!config.enabled) {
        continue;
      }

      // Filter by mode type
      if (mode === 'whatsapp' && config.type !== 'whatsapp') {
        continue;
      }
      if (mode === 'email' && config.type !== 'email') {
        continue;
      }
      // Normal mode runs everything

      // Filter by region if specified
      if (modeConfig.regions && modeConfig.regions.length > 0) {
        if (!modeConfig.regions.includes(config.region)) {
          continue;
        }
      }

      // Filter by specific sources if specified
      if (modeConfig.sources && modeConfig.sources.length > 0) {
        if (!modeConfig.sources.includes(key) && !modeConfig.sources.includes(config.name)) {
          continue;
        }
      }

      // Skip excluded sources
      if (modeConfig.excludedSources && modeConfig.excludedSources.length > 0) {
        if (modeConfig.excludedSources.includes(key) || modeConfig.excludedSources.includes(config.name)) {
          continue;
        }
      }

      sources.push({ key, config });
    }

    return sources;
  }

  /**
   * Get target insertions for a mode run
   */
  getTargetForMode(mode) {
    const modeConfig = this.config.modes[mode];
    const dailyTarget = this.config.targets.dailyInsertionTarget[mode];

    // If no daily target, use per-run target
    if (dailyTarget === 0) {
      return modeConfig.targetInsertionsPerRun;
    }

    // Calculate remaining to reach daily target
    const remaining = dailyTarget - this.dailyStats[mode];

    // Return the lesser of: per-run target or remaining
    if (modeConfig.targetInsertionsPerRun === 0) {
      return remaining;
    }

    return Math.min(modeConfig.targetInsertionsPerRun, remaining);
  }

  /**
   * Calculate next run time for a mode
   */
  getNextRunTime(mode) {
    const modeConfig = this.config.modes[mode];
    if (!modeConfig || !modeConfig.schedule || modeConfig.schedule.length === 0) {
      return null;
    }

    const currentMinutes = this._getCurrentMinutes();
    let nextWindow = null;
    let minDiff = Infinity;

    for (const window of modeConfig.schedule) {
      const start = this._parseTimeToMinutes(window.start);

      let diff = start - currentMinutes;
      if (diff <= 0) {
        // This window's start has passed, check if we're still within it
        const end = this._parseTimeToMinutes(window.end);
        if (currentMinutes <= end) {
          return { now: true, window };
        }
        // Window has passed, schedule for tomorrow
        diff = 1440 + start - currentMinutes; // 1440 = 24 hours in minutes
      }

      if (diff < minDiff) {
        minDiff = diff;
        nextWindow = window;
      }
    }

    if (nextWindow) {
      const hours = Math.floor(minDiff / 60);
      const minutes = minDiff % 60;
      return { now: false, window: nextWindow, in: `${hours}h ${minutes}m` };
    }

    return null;
  }

  /**
   * Get summary of all modes' status
   */
  async getStatusSummary() {
    const stats = await getCombinedStats();

    const summary = {
      currentTime: this.getCurrentTime(),
      timezone: this.config.general.timezone,
      dailyStats: this.dailyStats,
      targets: this.config.targets.dailyInsertionTarget,
      modes: {}
    };

    for (const mode of ['whatsapp', 'email', 'normal']) {
      const modeConfig = this.config.modes[mode];
      const check = this.shouldRun(mode);
      const nextRun = this.getNextRunTime(mode);

      summary.modes[mode] = {
        enabled: modeConfig.enabled,
        canRun: check.canRun,
        reason: check.reason,
        runsToday: this.runHistory[mode].count,
        insertionsToday: this.dailyStats[mode],
        targetPerRun: modeConfig.targetInsertionsPerRun,
        dailyTarget: this.config.targets.dailyInsertionTarget[mode],
        maxRunsPerDay: modeConfig.maxRunsPerDay,
        nextRun
      };
    }

    if (stats) {
      summary.databaseStats = stats;
    }

    return summary;
  }

  /**
   * Logging helper
   */
  log(message, level = 'info') {
    const levels = { debug: 0, info: 1, warn: 2, error: 3 };
    const configLevel = this.config.logging.logLevel || 'info';

    if (levels[level] >= levels[configLevel]) {
      const timestamp = new Date().toISOString();
      const prefix = `[${timestamp}] [${level.toUpperCase()}]`;

      if (level === 'error') {
        console.error(`${prefix} ${message}`);
      } else if (level === 'warn') {
        console.warn(`${prefix} ${message}`);
      } else {
        console.log(`${prefix} ${message}`);
      }
    }
  }

  /**
   * Wait for next scheduled run
   */
  async waitForNextRun() {
    const intervalSeconds = this.config.general.loopIntervalSeconds || 300;

    return new Promise(resolve => {
      const timer = setTimeout(() => {
        resolve();
      }, intervalSeconds * 1000);

      // Allow cancellation
      this._currentWaitTimer = timer;
    });
  }

  /**
   * Cancel current wait
   */
  cancelWait() {
    if (this._currentWaitTimer) {
      clearTimeout(this._currentWaitTimer);
      this._currentWaitTimer = null;
    }
  }
}

module.exports = SchedulerService;
