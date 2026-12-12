const { GoogleAuth } = require('google-auth-library');
const { sheets } = require('@googleapis/sheets');
const fs = require('fs');

const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '1-6KJRvcVzk41H7AOGcmDisaDmUSA7iRMTE2XtalnNBM';

// Check if Google Sheets is configured (try multiple paths)
const CREDENTIALS_PATHS = [
  process.env.GOOGLE_APPLICATION_CREDENTIALS,
  'credentials.json',
  'src/config/google_creds.json',
  'config/google_creds.json'
].filter(Boolean);

let googleSheetsEnabled = CREDENTIALS_PATHS.some(p => fs.existsSync(p));
const GOOGLE_CREDENTIALS_PATH = CREDENTIALS_PATHS.find(p => fs.existsSync(p)) || 'credentials.json';

/**
 * Initialize Google Sheets API
 */
async function getSheetsClient() {
  if (!googleSheetsEnabled) {
    throw new Error('Google Sheets credentials not configured');
  }

  const auth = new GoogleAuth({
    keyFile: GOOGLE_CREDENTIALS_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  const client = await sheets({
    version: 'v4',
    auth: auth,
  });

  return client;
}

/**
 * Ensure sheet exists with headers
 */
async function ensureSheet(sheetsClient, sheetTitle, headers) {
  try {
    // Try to get the sheet to check if it exists
    await sheetsClient.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${sheetTitle}!A1:Z1`,
    });
  } catch (e) {
    // Sheet doesn't exist, create it
    await sheetsClient.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [
          {
            addSheet: {
              properties: {
                title: sheetTitle,
              },
            },
          },
        ],
      },
    }).catch(() => {});
  }

  // Add headers if sheet is empty
  try {
    const existingData = await sheetsClient.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${sheetTitle}!A1:${String.fromCharCode(65 + headers.length - 1)}1`,
    });

    if (!existingData.data.values || existingData.data.values.length === 0) {
      await sheetsClient.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${sheetTitle}!A1:${String.fromCharCode(65 + headers.length - 1)}1`,
        valueInputOption: 'USER_ENTERED',
        resource: {
          values: [headers],
        },
      });
    }
  } catch (e) {
    // Try adding headers anyway
    await sheetsClient.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${sheetTitle}!A1:${String.fromCharCode(65 + headers.length - 1)}1`,
      valueInputOption: 'USER_ENTERED',
      resource: {
        values: [headers],
      },
    }).catch(() => {});
  }
}

/**
 * Append data to Google Sheet (without clearing existing data)
 * Only appends new rows - never deletes existing data
 */
async function appendToSheet(data, sheetTitle = 'Whatsapp_Queue') {
  if (!SPREADSHEET_ID || !googleSheetsEnabled) {
    return false;
  }

  try {
    const sheetsClient = await getSheetsClient();

    // Default headers for WhatsApp queue
    const defaultHeaders = ['Company Name', 'Phone Number', 'WhatsApp Link', 'Category', 'Follow-up 1', 'Follow-up 2', 'List Link'];
    await ensureSheet(sheetsClient, sheetTitle, defaultHeaders);

    // Append all new data (without clearing existing)
    if (data.length > 0) {
      await sheetsClient.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: `${sheetTitle}!A2:Z`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        resource: {
          values: data,
        },
      });

      console.log(`✅ Data uploaded to Google Sheets (${sheetTitle}): ${data.length} rows`);
      return true;
    }
  } catch (error) {
    // Only log error if it's not a credentials issue
    if (error.message !== 'Google Sheets credentials not configured') {
      console.error('❌ Error uploading to Google Sheets:', error.message);
    }
    return false;
  }

  return false;
}

/**
 * Get current timestamp in Asia/Kolkata timezone
 * Used for consistent timestamp formatting across the application
 */
function getKolkataTimestamp() {
  return new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
}

/**
 * Append email leads to Google Sheets (valid leads only)
 */
async function appendEmailLeads(emailLeads) {
  if (!emailLeads || emailLeads.length === 0) {
    return false;
  }

  const data = emailLeads.map(lead => [
    lead.company_name || '',
    lead.email || '',
    lead.category || '',
    lead.website || '',
    lead.phone_number || '',
    lead.country || '',
    lead.source || '',
    lead.scraper_url || '',
    lead.validation || 'valid',
    lead.status || 'new',
    // Company details for AI personalization
    lead.company_industry || '',
    lead.company_size || '',
    lead.company_description || '',
    lead.company_location || '',
    lead.company_founded || '',
    // Sequence Step 1
    lead.sequence_step1_subject || '',
    lead.sequence_step1_body || '',
    lead.sequence_step1_wait_days || 0,
    // Sequence Step 2
    lead.sequence_step2_subject || '',
    lead.sequence_step2_body || '',
    lead.sequence_step2_wait_days || 4,
    // Sequence Step 3
    lead.sequence_step3_subject || '',
    lead.sequence_step3_body || '',
    lead.sequence_step3_wait_days || 8,
    // Sequence Step 4
    lead.sequence_step4_subject || '',
    lead.sequence_step4_body || '',
    lead.sequence_step4_wait_days || 12,
    // Sequence Step 5
    lead.sequence_step5_subject || '',
    lead.sequence_step5_body || '',
    lead.sequence_step5_wait_days || 16,
    // Sequence Step 6
    lead.sequence_step6_subject || '',
    lead.sequence_step6_body || '',
    lead.sequence_step6_wait_days || 20,
    // Sequence Step 7
    lead.sequence_step7_subject || '',
    lead.sequence_step7_body || '',
    lead.sequence_step7_wait_days || 24,
    // Sequence metadata
    lead.is_ai_generated || 0,
    lead.sequence_model || 'sales-expert',
    getKolkataTimestamp()  // Use Asia/Kolkata timezone
  ]);

  const headers = [
    'Company Name',
    'Email',
    'Category',
    'Website',
    'Phone',
    'Country',
    'Source',
    'Scraper URL',
    'Validation',
    'Status',
    'Industry',
    'Company Size',
    'Description',
    'Location',
    'Founded',
    // Step 1
    'Step 1 Subject',
    'Step 1 Body',
    'Step 1 Wait Days',
    // Step 2
    'Step 2 Subject',
    'Step 2 Body',
    'Step 2 Wait Days',
    // Step 3
    'Step 3 Subject',
    'Step 3 Body',
    'Step 3 Wait Days',
    // Step 4
    'Step 4 Subject',
    'Step 4 Body',
    'Step 4 Wait Days',
    // Step 5
    'Step 5 Subject',
    'Step 5 Body',
    'Step 5 Wait Days',
    // Step 6
    'Step 6 Subject',
    'Step 6 Body',
    'Step 6 Wait Days',
    // Step 7
    'Step 7 Subject',
    'Step 7 Body',
    'Step 7 Wait Days',
    // Metadata
    'AI Generated',
    'Model',
    'Added At'
  ];

  if (!SPREADSHEET_ID || !googleSheetsEnabled) {
    return false;
  }

  try {
    const sheetsClient = await getSheetsClient();
    await ensureSheet(sheetsClient, 'Leads', headers);

    await sheetsClient.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Leads!A2:Z',
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      resource: {
        values: data,
      },
    });

    console.log(`✅ Email leads uploaded to Google Sheets: ${emailLeads.length} rows`);
    return true;
  } catch (error) {
    // Only log error if it's not a credentials issue
    if (error.message !== 'Google Sheets credentials not configured') {
      console.error('❌ Error uploading email leads to Google Sheets:', error.message);
    }
    return false;
  }
}

/**
 * Append disqualified leads to Discard_Log sheet
 * Only for disqualified leads with reasons
 * @param {Object} leadData - Lead data with scraper_url, scraped_info, etc.
 */
async function appendDisqualifiedLead(leadData) {
  if (!SPREADSHEET_ID || !googleSheetsEnabled) {
    return false;
  }

  // scraped_info is a JSON string of what was scraped/not scraped
  const scrapedInfoStr = leadData.scraped_info
    ? JSON.stringify(leadData.scraped_info)
    : '{}';

  const data = [
    leadData.scraper_url || '',
    leadData.company_name || '',
    leadData.website || '',
    leadData.email || '',
    leadData.category || '',
    leadData.phone_number || '',
    leadData.country || '',
    leadData.source || '',
    scrapedInfoStr,  // JSON string of scraped info
    leadData.reason || '',
    getKolkataTimestamp()  // Use Asia/Kolkata timezone
  ];

  const headers = [
    'Scraper URL',
    'Company Name',
    'Website',
    'Email',
    'Category',
    'Phone',
    'Country',
    'Source',
    'Scraped Info',
    'Reason',
    'Discarded At'
  ];

  try {
    const sheetsClient = await getSheetsClient();
    await ensureSheet(sheetsClient, 'Discard_Log', headers);

    await sheetsClient.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Discard_Log!A2:Z',
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      resource: {
        values: [data],
      },
    });

    console.log(`         📝 Disqualified lead logged to Discard_Log`);
    return true;
  } catch (error) {
    // Only log error if it's not a credentials issue
    if (error.message !== 'Google Sheets credentials not configured') {
      console.error('❌ Error logging disqualified lead:', error.message);
    }
    return false;
  }
}

/**
 * Export leads with sequences from SQLite to Google Sheets
 * This is used after sequences are generated to export complete lead data
 * @param {Array} leads - Array of lead objects from SQLite with sequence data
 * @returns {Promise<boolean>}
 */
async function exportLeadsWithSequences(leads) {
  if (!leads || leads.length === 0) {
    return false;
  }

  if (!SPREADSHEET_ID || !googleSheetsEnabled) {
    return false;
  }

  const data = leads.map(lead => [
    lead.company_name || '',
    lead.email || '',
    lead.category || '',
    lead.website || '',
    lead.phone_number || '',
    lead.country || '',
    lead.source || '',
    lead.scraper_url || '',
    lead.validation_status || 'valid',
    lead.status || 'new',
    // Company details for AI personalization
    lead.company_industry || '',
    lead.company_size || '',
    lead.company_description || '',
    lead.company_location || '',
    lead.company_founded || '',
    // Sequence Step 1
    lead.sequence_step1_subject || '',
    lead.sequence_step1_body || '',
    lead.sequence_step1_wait_days || 0,
    // Sequence Step 2
    lead.sequence_step2_subject || '',
    lead.sequence_step2_body || '',
    lead.sequence_step2_wait_days || 4,
    // Sequence Step 3
    lead.sequence_step3_subject || '',
    lead.sequence_step3_body || '',
    lead.sequence_step3_wait_days || 8,
    // Sequence Step 4
    lead.sequence_step4_subject || '',
    lead.sequence_step4_body || '',
    lead.sequence_step4_wait_days || 12,
    // Sequence Step 5
    lead.sequence_step5_subject || '',
    lead.sequence_step5_body || '',
    lead.sequence_step5_wait_days || 16,
    // Sequence Step 6
    lead.sequence_step6_subject || '',
    lead.sequence_step6_body || '',
    lead.sequence_step6_wait_days || 20,
    // Sequence Step 7
    lead.sequence_step7_subject || '',
    lead.sequence_step7_body || '',
    lead.sequence_step7_wait_days || 24,
    // Sequence metadata
    lead.is_ai_generated || 0,
    lead.sequence_model || 'sales-expert',
    getKolkataTimestamp()
  ]);

  const headers = [
    'Company Name',
    'Email',
    'Category',
    'Website',
    'Phone',
    'Country',
    'Source',
    'Scraper URL',
    'Validation',
    'Status',
    'Industry',
    'Company Size',
    'Description',
    'Location',
    'Founded',
    // Step 1
    'Step 1 Subject',
    'Step 1 Body',
    'Step 1 Wait Days',
    // Step 2
    'Step 2 Subject',
    'Step 2 Body',
    'Step 2 Wait Days',
    // Step 3
    'Step 3 Subject',
    'Step 3 Body',
    'Step 3 Wait Days',
    // Step 4
    'Step 4 Subject',
    'Step 4 Body',
    'Step 4 Wait Days',
    // Step 5
    'Step 5 Subject',
    'Step 5 Body',
    'Step 5 Wait Days',
    // Step 6
    'Step 6 Subject',
    'Step 6 Body',
    'Step 6 Wait Days',
    // Step 7
    'Step 7 Subject',
    'Step 7 Body',
    'Step 7 Wait Days',
    // Metadata
    'AI Generated',
    'Model',
    'Added At'
  ];

  try {
    const sheetsClient = await getSheetsClient();
    await ensureSheet(sheetsClient, 'Leads', headers);

    await sheetsClient.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Leads!A2:Z',
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      resource: {
        values: data,
      },
    });

    console.log(`✅ Exported ${leads.length} leads with sequences to Google Sheets`);
    return true;
  } catch (error) {
    // Only log error if it's not a credentials issue
    if (error.message !== 'Google Sheets credentials not configured') {
      console.error('❌ Error exporting to Google Sheets:', error.message);
    }
    return false;
  }
}

module.exports = {
  appendToSheet,
  appendEmailLeads,
  appendDisqualifiedLead,
  exportLeadsWithSequences,
  getSheetsClient
};
