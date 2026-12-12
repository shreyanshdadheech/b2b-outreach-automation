/**
 * Normalize phone number to E.164 format
 * @param {string} phone - The phone number to normalize
 * @returns {string|null} - Normalized phone number or null if invalid
 */
function normalizePhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') {
    return null;
  }

  // Remove ALL whitespace and special characters except + and digits
  let cleaned = phone.trim().replace(/\s/g, '').replace(/[\-\(\)]/g, '');

  // If already has +965, clean it up
  if (cleaned.includes('+965')) {
    // Remove any extra +965 if there are duplicates
    cleaned = cleaned.replace(/\+965\+965/g, '+965');
    // Ensure format is +965 followed by 8 digits (extract just the digits after +965)
    const match = cleaned.match(/\+965(\d{8})/);
    if (match) {
      return `+965${match[1]}`;
    }
  }

  // If no +965 but has 8 digits (Kuwait phone format), add it
  if (!cleaned.includes('+965')) {
    // Extract ONLY digits
    const digitsOnly = cleaned.replace(/\D/g, '');
    if (digitsOnly.length === 8) {
      return `+965${digitsOnly}`;
    }
    // If more than 8 digits, take first 8
    if (digitsOnly.length > 8) {
      return `+965${digitsOnly.substring(0, 8)}`;
    }
  }

  return null;
}

/**
 * Validate phone number format
 * @param {string} phoneNumber - Phone number to validate
 * @returns {Object} - Validation result {valid, reason}
 */
function validatePhoneNumber(phoneNumber) {
  if (!phoneNumber) {
    return { valid: false, reason: 'Phone number is missing' };
  }

  // Check E.164 format
  const e164Pattern = /^\+\d{1,3}\d{6,14}$/;
  if (!e164Pattern.test(phoneNumber)) {
    return { valid: false, reason: 'Invalid E.164 format' };
  }

  // Check Kuwait specific format
  if (phoneNumber.startsWith('+965')) {
    const digits = phoneNumber.substring(4);
    if (digits.length !== 8) {
      return { valid: false, reason: 'Kuwait phone numbers must be 8 digits' };
    }
  }

  return { valid: true, reason: null };
}

/**
 * Validate and normalize phone number
 * @param {string} phone - Raw phone number
 * @returns {Object} - {normalized, valid, reason}
 */
function processPhoneNumber(phone) {
  const normalized = normalizePhoneNumber(phone);

  if (!normalized) {
    return {
      normalized: null,
      valid: false,
      reason: 'Could not normalize phone number'
    };
  }

  const validation = validatePhoneNumber(normalized);

  return {
    normalized,
    valid: validation.valid,
    reason: validation.reason
  };
}

module.exports = {
  normalizePhoneNumber,
  validatePhoneNumber,
  processPhoneNumber
};
