const YellowPagesBahrainScraper = require('./src/scrapers/whatsapp/yellowPagesBahrain');

async function testBahrainScraper() {
  console.log('🧪 Starting YellowPages Bahrain Test Scraper...\n');

  const scraper = new YellowPagesBahrainScraper({
    maxCompanies: 5, // Test with just 5 companies
    categories: null // Test all categories
  });

  try {
    const stats = await scraper.scrape();
    console.log('\n✅ Test completed!');
    console.log('Final stats:', stats);
  } catch (error) {
    console.error('❌ Test failed:', error);
  }
}

testBahrainScraper();
