const { appendToSheet } = require('./src/utils/googleSheets');

async function testGoogleSheets() {
  console.log('🧪 Testing Google Sheets Upload...\n');

  const testData = [
    ['Test Company 1', '+97312345678', 'https://wa.me/97312345678?text=test', 'Test Category', 'Followup 1', 'Followup 2', 'https://example.com/1'],
    ['Test Company 2', '+97387654321', 'https://wa.me/97387654321?text=test', 'Test Category', 'Followup 1', 'Followup 2', 'https://example.com/2'],
    ['Test Company 3', '+97311112222', 'https://wa.me/97311112222?text=test', 'Test Category', 'Followup 1', 'Followup 2', 'https://example.com/3'],
  ];

  console.log('Test data:', testData);
  console.log(`\n📤 Uploading ${testData.length} test rows to Google Sheets...`);

  const result = await appendToSheet(testData);

  if (result) {
    console.log('\n✅ Google Sheets upload successful!');
    console.log('Please check your Google Sheet for the test data.');
  } else {
    console.log('\n❌ Google Sheets upload failed!');
    console.log('Please check:');
    console.log('  1. SPREADSHEET_ID in .env');
    console.log('  2. GOOGLE_APPLICATION_CREDENTIALS path');
    console.log('  3. Service account email has editor access');
  }
}

testGoogleSheets();
