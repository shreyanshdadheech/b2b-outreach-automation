const YellowPagesBahrainScraper = require('./src/scrapers/whatsapp/yellowPagesBahrain');

async function testWithDebug() {
  console.log('🧪 Starting YellowPages Bahrain Debug Test...\n');

  const scraper = new YellowPagesBahrainScraper({
    maxCompanies: 3, // Test with just 3 companies
    categories: ['Real Estate'] // Test with one working category
  });

  // Monkey patch the appendToSheet to see what data is being passed
  const originalAppendToSheet = require('./src/utils/googleSheets').appendToSheet;
  const { appendToSheet } = require('./src/utils/googleSheets');

  // Override to add debug logging
  require('./src/utils/googleSheets').appendToSheet = async function(data) {
    console.log('\n📊 Google Sheets Upload Debug:');
    console.log(`  Rows to upload: ${data.length}`);
    if (data.length > 0) {
      console.log('  First row:', data[0]);
    }
    const result = await originalAppendToSheet(data);
    return result;
  };

  try {
    const stats = await scraper.scrape();
    console.log('\n✅ Test completed!');
    console.log('Final stats:', stats);
    console.log('\n📊 Sheet data collected:', scraper.sheetData.length);
    if (scraper.sheetData.length > 0) {
      console.log('Sample row:', scraper.sheetData[0]);
    }
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

testWithDebug();
