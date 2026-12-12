/**
 * Create WhatsApp link with pre-filled message
 * @param {string} phoneNumber - Phone number in any format (e.g., +971XXXXXXXX, +965XXXXXXXX)
 * @param {string} message - Pre-filled message
 * @returns {string} - WhatsApp link
 */
function createWhatsAppLink(phoneNumber, message) {
  // Remove the + symbol and any spaces/dashes
  // This handles numbers like: +971 55 355 3450, +971-55-355-3450, +971553553450
  const cleanNumber = phoneNumber.replace(/[+\s\-]/g, '');

  // Encode the message for URL
  const encodedMessage = encodeURIComponent(message);

  // Use the cleaned number directly without adding any country code
  return `https://wa.me/${cleanNumber}?text=${encodedMessage}`;
}

/**
 * Random delay to mimic human behavior
 * @param {number} min - Minimum delay in ms
 * @param {number} max - Maximum delay in ms
 * @returns {number} - Delay in ms
 */
function randomDelay(min = 1000, max = 3000) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Sleep for specified milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Check if a category matches ICP
 * @param {string} categoryName - The category name to check
 * @param {Object} icpCategories - ICP categories object
 * @param {Array} excludedCategories - Categories to exclude
 * @returns {Object|null} - Returns {category, group} if match, null otherwise
 */
function checkICPCategory(categoryName, icpCategories, excludedCategories = []) {
  if (!categoryName) return null;

  const normalized = categoryName.toLowerCase().trim();

  // Skip excluded categories
  for (const excluded of excludedCategories) {
    if (normalized.includes(excluded.toLowerCase())) {
      return null;
    }
  }

  for (const [group, keywords] of Object.entries(icpCategories)) {
    for (const keyword of keywords) {
      if (normalized.includes(keyword.toLowerCase())) {
        return { category: categoryName, group, matchedKeyword: keyword };
      }
    }
  }

  return null;
}

module.exports = {
  createWhatsAppLink,
  randomDelay,
  sleep,
  checkICPCategory
};
