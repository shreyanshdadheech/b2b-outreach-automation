require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

// Supabase configuration (MANDATORY)
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ ERROR: SUPABASE_URL and SUPABASE_KEY are required!');
  console.error('Please add these to your .env file:');
  console.error('SUPABASE_URL=your-project-url');
  console.error('SUPABASE_KEY=your-service-role-key');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

/**
 * Check if phone number exists in Supabase
 * @param {string} phoneNumber - Phone number to check
 * @returns {Promise<boolean>} - True if exists, false otherwise
 */
async function checkPhoneNumberExists(phoneNumber) {
  try {
    const { data, error } = await supabase
      .from('whatsapp_leads')
      .select('phone_number')
      .eq('phone_number', phoneNumber)
      .limit(1);

    if (error) {
      console.log('⚠️  Error checking phone number:', error.message);
      return false;
    }

    return data && data.length > 0;
  } catch (error) {
    console.log('⚠️  Error checking phone number:', error.message);
    return false;
  }
}

/**
 * Insert a new lead into Supabase
 * @param {Object} leadData - Lead data to insert
 * @returns {Promise<boolean>} - True if successful, false otherwise
 */
async function insertLead(leadData) {
  try {
    const { error } = await supabase
      .from('whatsapp_leads')
      .insert([{
        company_name: leadData.companyName,
        phone_number: leadData.phoneNumber,
        category: leadData.category,
        whatsapp_link: leadData.whatsappLink,
        follow_up_1: leadData.followUp1,
        follow_up_2: leadData.followUp2,
        list_link: leadData.listLink,
        status: 'new',
        validated: false,
        rejected: false,
        rejection_reason: null,
        created_at: new Date().toISOString()
      }]);

    if (error) {
      console.log('⚠️  Error inserting lead:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.log('⚠️  Error inserting lead:', error.message);
    return false;
  }
}

/**
 * Update lead status after validation
 * @param {string} phoneNumber - Phone number to update
 * @param {string} status - New status ('ready' or 'rejected')
 * @param {boolean} validated - Whether lead passed validation
 * @param {boolean} rejected - Whether lead was rejected
 * @param {string} rejectionReason - Reason for rejection (if rejected)
 * @returns {Promise<boolean>} - True if successful, false otherwise
 */
async function updateLeadStatus(phoneNumber, status, validated, rejected, rejectionReason = null) {
  try {
    const updateData = {
      status,
      validated,
      rejected
    };

    if (rejectionReason) {
      updateData.rejection_reason = rejectionReason;
    }

    const { error } = await supabase
      .from('whatsapp_leads')
      .update(updateData)
      .eq('phone_number', phoneNumber);

    if (error) {
      console.log('⚠️  Error updating lead status:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.log('⚠️  Error updating lead status:', error.message);
    return false;
  }
}

/**
 * Check if email exists in email_leads table
 * @param {string} email - Email to check
 * @returns {Promise<boolean>} - True if exists, false otherwise
 */
async function checkEmailExists(email) {
  try {
    const { data, error } = await supabase
      .from('email_leads')
      .select('email')
      .eq('email', email)
      .limit(1);

    if (error) {
      console.log('⚠️  Error checking email:', error.message);
      return false;
    }

    return data && data.length > 0;
  } catch (error) {
    console.log('⚠️  Error checking email:', error.message);
    return false;
  }
}

/**
 * Check if website domain was already scraped (has leads with this website)
 * @param {string} websiteUrl - Website URL to check
 * @returns {Promise<boolean>} - True if website domain exists in database
 */
async function checkWebsiteDomainExists(websiteUrl) {
  if (!websiteUrl) return false;

  try {
    // Extract domain from URL
    const domain = new URL(websiteUrl).hostname.toLowerCase();

    // Query for any email lead with matching website domain
    const { data, error } = await supabase
      .from('email_leads')
      .select('website')
      .like('website', `%${domain}%`)
      .limit(1);

    if (error) {
      console.log('⚠️  Error checking website domain:', error.message);
      return false;
    }

    if (!data || data.length === 0) {
      return false;
    }

    // Verify the domain actually matches (not just substring)
    for (const row of data) {
      if (row.website) {
        try {
          const existingDomain = new URL(row.website).hostname.toLowerCase();
          if (existingDomain === domain || existingDomain.endsWith('.' + domain) || domain.endsWith('.' + existingDomain)) {
            return true;
          }
        } catch {
          continue;
        }
      }
    }

    return false;
  } catch (error) {
    console.log('⚠️  Error checking website domain:', error.message);
    return false;
  }
}

/**
 * Insert a new email lead into Supabase
 * @param {Object} leadData - Email lead data to insert
 * @returns {Promise<boolean>} - True if successful, false otherwise
 */
async function insertEmailLead(leadData) {
  try {
    const { error } = await supabase
      .from('email_leads')
      .insert([{
        company_name: leadData.companyName,
        email: leadData.email,
        category: leadData.category,
        website: leadData.website || null,
        phone_number: leadData.phoneNumber || null,
        country: leadData.country || null,
        source: leadData.source || null,
        scraper_url: leadData.scraperUrl || null,  // Store scraper URL
        validation: leadData.validation || 'valid',  // 'valid', 'not valid', 'not found'
        status: 'new',
        validated: false,
        rejected: false,
        rejection_reason: null,
        created_at: new Date().toISOString()
      }]);

    if (error) {
      console.log('⚠️  Error inserting email lead:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.log('⚠️  Error inserting email lead:', error.message);
    return false;
  }
}

/**
 * Get statistics about leads
 * @param {string} leadType - Type of leads ('whatsapp' or 'email' or 'all')
 * @returns {Promise<Object>} - Statistics object
 */
async function getStats(leadType = 'whatsapp') {
  try {
    let tableName = leadType === 'email' ? 'email_leads' : 'whatsapp_leads';

    const { data, error } = await supabase
      .from(tableName)
      .select('status, validated, rejected, created_at');

    if (error) {
      console.log('⚠️  Error getting stats:', error.message);
      return null;
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    const stats = {
      total: data.length,
      new: data.filter(l => l.status === 'new').length,
      ready: data.filter(l => l.status === 'ready').length,
      rejected: data.filter(l => l.status === 'rejected').length,
      validated: data.filter(l => l.validated).length,
      not_validated: data.filter(l => !l.validated).length,
      inserted_today: data.filter(l => l.created_at >= todayStart).length
    };

    return stats;
  } catch (error) {
    console.log('⚠️  Error getting stats:', error.message);
    return null;
  }
}

/**
 * Get combined statistics for both whatsapp and email leads
 * @returns {Promise<Object>} - Combined statistics object
 */
async function getCombinedStats() {
  try {
    const [whatsappStats, emailStats] = await Promise.all([
      getStats('whatsapp'),
      getStats('email')
    ]);

    return {
      whatsapp: whatsappStats,
      email: emailStats,
      total: {
        inserted_today: (whatsappStats?.inserted_today || 0) + (emailStats?.inserted_today || 0),
        total: (whatsappStats?.total || 0) + (emailStats?.total || 0)
      }
    };
  } catch (error) {
    console.log('⚠️  Error getting combined stats:', error.message);
    return null;
  }
}

/**
 * Check if scraper URL was already processed (has any leads or was disqualified)
 * @param {string} scraperUrl - The scraper URL (e.g., europages company page)
 * @returns {Promise<boolean>} - True if URL was already processed
 */
async function checkScraperUrlExists(scraperUrl) {
  if (!scraperUrl) return false;

  try {
    // Check both email_leads and processed_scraper_urls tables
    const [leadsResult, processedResult] = await Promise.all([
      supabase
        .from('email_leads')
        .select('id')
        .eq('scraper_url', scraperUrl)
        .limit(1),
      supabase
        .from('processed_scraper_urls')
        .select('id')
        .eq('scraper_url', scraperUrl)
        .limit(1)
    ]);

    // Return true if found in either table
    return (leadsResult.data && leadsResult.data.length > 0) ||
           (processedResult.data && processedResult.data.length > 0);
  } catch (error) {
    console.log('⚠️  Error checking scraper URL:', error.message);
    return false;
  }
}

/**
 * Mark a scraper URL as processed with results
 * Creates a record in processed_scraper_urls table to track which URLs were already scraped
 * @param {Object} data - { scraperUrl, source, status, emailsFound, genericEmails, reason }
 * @returns {Promise<boolean>}
 */
async function markScraperUrlProcessed(data) {
  const {
    scraperUrl,
    source,
    status, // 'success', 'no_email', 'disqualified', 'skipped'
    emailsFound = 0,
    genericEmails = 0,
    scrapedInfo = {},
    reason = ''
  } = data;

  if (!scraperUrl) {
    return false;
  }

  try {
    const { error } = await supabase
      .from('processed_scraper_urls')
      .upsert({
        scraper_url: scraperUrl,
        source: source || 'unknown',
        status: status,
        emails_found: emailsFound,
        generic_emails: genericEmails,
        scraped_info: scrapedInfo,
        reason: reason,
        processed_at: new Date().toISOString()
      }, {
        onConflict: 'scraper_url'
      });

    if (error) {
      console.log('⚠️  Error marking scraper URL as processed:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.log('⚠️  Error marking scraper URL as processed:', error.message);
    return false;
  }
}

module.exports = {
  checkPhoneNumberExists,
  insertLead,
  updateLeadStatus,
  checkEmailExists,
  checkWebsiteDomainExists,
  checkScraperUrlExists,
  markScraperUrlProcessed,
  insertEmailLead,
  getStats,
  getCombinedStats,
  supabase
};
