/**
 * Date Utility Functions
 * Helper functions for date manipulation and formatting
 */

/**
 * Get today's date in YYYY-MM-DD format
 */
function today() {
  return new Date().toISOString().split('T')[0];
}

/**
 * Get date string for a date object
 */
function toDateString(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  return date.toISOString().split('T')[0];
}

/**
 * Get date string with time
 */
function toDateTimeString(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Add days to a date
 */
function addDays(date, days) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * Add business days (skip weekends)
 */
function addBusinessDays(date, days) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  const result = new Date(date);
  let added = 0;

  while (added < days) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) { // Skip Sunday (0) and Saturday (6)
      added++;
    }
  }

  return result;
}

/**
 * Get the difference in days between two dates
 */
function daysBetween(date1, date2) {
  if (!(date1 instanceof Date)) {
    date1 = new Date(date1);
  }
  if (!(date2 instanceof Date)) {
    date2 = new Date(date2);
  }

  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.floor((date2 - date1) / msPerDay);
}

/**
 * Check if a date is today
 */
function isToday(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  return toDateString(date) === today();
}

/**
 * Check if a date is in the past
 */
function isPast(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  return date < new Date();
}

/**
 * Check if a date is in the future
 */
function isFuture(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  return date > new Date();
}

/**
 * Get start of day (midnight)
 */
function startOfDay(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

/**
 * Get end of day (23:59:59.999)
 */
function endOfDay(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }
  const result = new Date(date);
  result.setHours(23, 59, 59, 999);
  return result;
}

/**
 * Get the week number for a date
 */
function getWeekNumber(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }

  const firstDayOfYear = new Date(date.getFullYear(), 0, 1);
  const pastDaysOfYear = (date - firstDayOfYear) / 86400000;

  return Math.ceil((pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7);
}

/**
 * Get the month name for a date
 */
function getMonthName(date, short = false) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }

  const months = short
    ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  return months[date.getMonth()];
}

/**
 * Format date in readable format
 */
function formatReadable(date, includeTime = false) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }

  const day = date.getDate();
  const month = getMonthName(date, true);
  const year = date.getFullYear();

  if (includeTime) {
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${day} ${month} ${year} ${hours}:${minutes}`;
  }

  return `${day} ${month} ${year}`;
}

/**
 * Parse date string and return Date object
 */
function parseDate(dateStr) {
  // Handle YYYY-MM-DD format
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(dateStr + 'T00:00:00');
  }

  // Handle ISO strings
  const date = new Date(dateStr);
  if (!isNaN(date.getTime())) {
    return date;
  }

  return null;
}

/**
 * Get a range of dates between start and end
 */
function getDateRange(startDate, endDate) {
  const dates = [];
  let current = new Date(startDate);

  while (current <= new Date(endDate)) {
    dates.push(new Date(current));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

/**
 * Get relative time string (e.g., "2 days ago", "in 3 hours")
 */
function getRelativeTime(date) {
  if (!(date instanceof Date)) {
    date = new Date(date);
  }

  const now = new Date();
  const diffMs = date - now;
  const diffSecs = Math.abs(diffMs) / 1000;
  const diffMins = diffSecs / 60;
  const diffHours = diffMins / 60;
  const diffDays = diffHours / 24;

  const suffix = diffMs < 0 ? 'ago' : 'in';

  if (diffSecs < 60) {
    return `just now`;
  } else if (diffMins < 60) {
    const mins = Math.round(diffMins);
    return mins === 1 ? `1 minute ${suffix}` : `${mins} minutes ${suffix}`;
  } else if (diffHours < 24) {
    const hours = Math.round(diffHours);
    return hours === 1 ? `1 hour ${suffix}` : `${hours} hours ${suffix}`;
  } else if (diffDays < 30) {
    const days = Math.round(diffDays);
    return days === 1 ? `1 day ${suffix}` : `${days} days ${suffix}`;
  } else {
    return formatReadable(date);
  }
}

/**
 * Calculate scheduled dates for a sequence
 */
function calculateSequenceDates(startDate, intervals) {
  const dates = [];
  let currentDate = new Date(startDate);

  for (let i = 0; i < intervals.length; i++) {
    currentDate = addBusinessDays(currentDate, intervals[i]);
    dates.push(new Date(currentDate));
  }

  return dates;
}

/**
 * Validate if a string is a valid date
 */
function isValidDate(dateStr) {
  const date = new Date(dateStr);
  return !isNaN(date.getTime());
}

/**
 * Get current timestamp
 */
function now() {
  return new Date();
}

/**
 * Get current timestamp in ISO format
 */
function nowISO() {
  return new Date().toISOString();
}

module.exports = {
  today,
  toDateString,
  toDateTimeString,
  addDays,
  addBusinessDays,
  daysBetween,
  isToday,
  isPast,
  isFuture,
  startOfDay,
  endOfDay,
  getWeekNumber,
  getMonthName,
  formatReadable,
  parseDate,
  getDateRange,
  getRelativeTime,
  calculateSequenceDates,
  isValidDate,
  now,
  nowISO
};
