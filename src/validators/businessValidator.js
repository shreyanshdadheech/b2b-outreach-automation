/**
 * Validate company name
 * @param {string} companyName - Company name to validate
 * @returns {Object} - Validation result {valid, reason}
 */
function validateCompanyName(companyName) {
  if (!companyName || typeof companyName !== 'string') {
    return { valid: false, reason: 'Company name is missing' };
  }

  const trimmed = companyName.trim();

  if (trimmed.length === 0) {
    return { valid: false, reason: 'Company name is empty' };
  }

  if (trimmed.length < 2) {
    return { valid: false, reason: 'Company name is too short' };
  }

  if (trimmed.length > 200) {
    return { valid: false, reason: 'Company name is too long' };
  }

  // Check if company name contains only special characters
  const specialOnly = /^[^a-zA-Z0-9\u0600-\u06FF]+$/.test(trimmed);
  if (specialOnly) {
    return { valid: false, reason: 'Company name contains only special characters' };
  }

  return { valid: true, reason: null };
}

/**
 * Validate category
 * @param {string} category - Category to validate
 * @param {Array} allowedCategories - List of allowed categories
 * @returns {Object} - Validation result {valid, reason}
 */
function validateCategory(category, allowedCategories = []) {
  if (!category || typeof category !== 'string') {
    return { valid: false, reason: 'Category is missing' };
  }

  const trimmed = category.trim();

  if (trimmed.length === 0) {
    return { valid: false, reason: 'Category is empty' };
  }

  // If allowed categories are provided, check if this category is allowed
  if (allowedCategories.length > 0) {
    const isAllowed = allowedCategories.some(allowed =>
      trimmed.toLowerCase().includes(allowed.toLowerCase()) ||
      allowed.toLowerCase().includes(trimmed.toLowerCase())
    );

    if (!isAllowed) {
      return { valid: false, reason: 'Category not in ICP list' };
    }
  }

  return { valid: true, reason: null };
}

/**
 * Validate list link (URL)
 * @param {string} listLink - URL to validate
 * @returns {Object} - Validation result {valid, reason}
 */
function validateListLink(listLink) {
  if (!listLink || typeof listLink !== 'string') {
    return { valid: false, reason: 'List link is missing' };
  }

  const trimmed = listLink.trim();

  if (trimmed.length === 0) {
    return { valid: false, reason: 'List link is empty' };
  }

  // Basic URL validation
  try {
    new URL(trimmed);
    return { valid: true, reason: null };
  } catch (error) {
    return { valid: false, reason: 'Invalid URL format' };
  }
}

/**
 * Validate complete business data
 * @param {Object} businessData - Business data to validate
 * @param {Array} allowedCategories - List of allowed categories
 * @returns {Object} - Validation result {valid, reasons}
 */
function validateBusinessData(businessData, allowedCategories = []) {
  const reasons = [];

  // Validate company name
  const nameValidation = validateCompanyName(businessData.companyName);
  if (!nameValidation.valid) {
    reasons.push(`Company name: ${nameValidation.reason}`);
  }

  // Validate phone number (should already be normalized)
  if (!businessData.phoneNumber) {
    reasons.push('Phone number is missing');
  }

  // Validate category
  const categoryValidation = validateCategory(businessData.category, allowedCategories);
  if (!categoryValidation.valid) {
    reasons.push(`Category: ${categoryValidation.reason}`);
  }

  // Validate WhatsApp link
  if (!businessData.whatsappLink) {
    reasons.push('WhatsApp link is missing');
  }

  // Validate list link
  const linkValidation = validateListLink(businessData.listLink);
  if (!linkValidation.valid) {
    reasons.push(`List link: ${linkValidation.reason}`);
  }

  return {
    valid: reasons.length === 0,
    reasons
  };
}

module.exports = {
  validateCompanyName,
  validateCategory,
  validateListLink,
  validateBusinessData
};
