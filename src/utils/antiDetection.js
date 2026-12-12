const { randomDelay, sleep } = require('./helpers.js');

/**
 * Perform human-like actions to avoid detection (optimized for speed)
 * @param {Page} page - Playwright page object
 */
async function performHumanLikeActions(page) {
  try {
    // Just 1-2 quick scroll actions
    const scrollActions = Math.floor(Math.random() * 2) + 1;

    for (let i = 0; i < scrollActions; i++) {
      const scrollPosition = Math.floor(Math.random() * 50);
      await page.evaluate((pos) => {
        const body = document.body;
        const html = document.documentElement;
        const height = Math.max(
          body ? body.scrollHeight : 0,
          html ? html.scrollHeight : 0,
          body ? body.offsetHeight : 0,
          html ? html.offsetHeight : 0,
          body ? body.clientHeight : 0,
          html ? html.clientHeight : 0
        );
        if (height > 0) {
          window.scrollTo({ top: pos * (height / 100), behavior: 'smooth' });
        }
      }, scrollPosition);

      // Short pause
      await sleep(randomDelay(200, 500));
    }

    // Quick scroll back to top
    await page.evaluate(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Quick mouse movement
    await page.mouse.move(
      Math.floor(Math.random() * 300) + 50,
      Math.floor(Math.random() * 200) + 50
    );

    // Short final pause
    await sleep(randomDelay(100, 300));
  } catch (e) {
    // If actions fail, just continue
    console.log('    ⚠️  Human-like actions skipped:', e.message);
  }
}

/**
 * Handle Cloudflare verification page
 * Skips after 15 seconds if still on challenge page
 * @param {Page} page - Playwright page object
 * @returns {Promise<boolean>} - True if passed, false if timeout
 */
async function handleCloudflare(page) {
  const maxWaitTime = 15000; // Maximum wait time of 15 seconds
  const checkInterval = 500; // Check every 500ms
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitTime) {
    try {
      // Check if Cloudflare challenge page is present
      const isCloudflare = await page.evaluate(() => {
        const title = document.title;
        const bodyText = document.body?.innerText || '';

        return (
          title.includes('Just a moment') ||
          title.includes('Please wait') ||
          title.includes('Checking your browser') ||
          title.includes('Security check') ||
          title.includes('Verify you are human') ||
          bodyText.includes('Please wait while your request is being verified') ||
          bodyText.includes('Checking your browser before accessing') ||
          bodyText.includes('Cloudflare') ||
          bodyText.includes('security check') ||
          bodyText.includes('Complete the security check') ||
          window.location.hostname.includes('challenge')
        );
      });

      if (isCloudflare) {
        const elapsed = Date.now() - startTime;
        console.log(`⏳ Bot detection detected! Waiting... (${elapsed / 1000}s)`);
        await sleep(checkInterval);
        continue;
      }

      // Challenge passed
      return true;

    } catch (e) {
      // Page might not be ready yet
      await sleep(checkInterval);
    }
  }

  console.log('⚠️  Bot detection timeout (15s), skipping this page...');
  return false;
}

/**
 * Enhanced bot detection handler for Europages
 * Simply checks for bot detection without waiting
 */
async function handleBotDetection(page) {
  try {
    // Check for various bot detection indicators
    const isBotDetection = await page.evaluate(() => {
      const title = document.title?.toLowerCase() || '';
      const bodyText = document.body?.innerText?.toLowerCase() || '';
      const bodyHtml = document.body?.innerHTML?.toLowerCase() || '';

      // Check for bot detection/challenge indicators
      const challengeIndicators = [
        title.includes('just a moment'),
        title.includes('please wait'),
        title.includes('checking your browser'),
        title.includes('security check'),
        title.includes('verify you are human'),
        title.includes('are you a human'),
        bodyText.includes('please wait while your request is being verified'),
        bodyText.includes('checking your browser before accessing'),
        bodyText.includes('complete the security check'),
        bodyText.includes('verifying you are human'),
        bodyHtml.includes('cf-challenge'),
        bodyHtml.includes('captcha'),
        bodyHtml.includes('hcaptcha'),
        bodyHtml.includes('recaptcha'),
        window.location.hostname.includes('challenge'),
        window.location.hostname.includes('cf-')
      ];

      // Check for common bot detection elements
      const hasChallengeElement = document.querySelector(
        '[data-sitekey], .cf-challenge, #captcha, .captcha, .hcaptcha, [data-theme]'
      );

      return challengeIndicators.some(i => i) || hasChallengeElement;
    });

    if (isBotDetection) {
      console.log('⚠️  Bot detection page detected - may have issues...');
      return false;
    }

    return true;

  } catch (e) {
    // Page might be loading
    return true;
  }
}

/**
 * Scroll and load all content (click "Load more" button)
 * @param {Page} categoryPage - Playwright page object
 */
async function scrollAndLoadAll(categoryPage) {
  let previousHeight = 0;
  let loadMoreVisible = true;
  let attempts = 0;
  const maxAttempts = 10; // Maximum "Load more" clicks

  // First, scroll to bottom to trigger any lazy loading
  await categoryPage.evaluate(() => {
    const body = document.body;
    const html = document.documentElement;
    const height = Math.max(
      body ? body.scrollHeight : 0,
      html ? html.scrollHeight : 0
    );
    if (height > 0) {
      window.scrollTo(0, height);
    }
  });
  await sleep(2000);

  // Keep clicking "Load more" until no more or max attempts reached
  while (loadMoreVisible && attempts < maxAttempts) {
    attempts++;

    // Look for "Load more" button
    const loadMoreButton = categoryPage.getByRole('button', { name: '+ Load more' });
    const isVisible = await loadMoreButton.isVisible().catch(() => false);

    if (isVisible) {
      console.log(`    📜 Clicking "Load more" (attempt ${attempts})...`);
      await loadMoreButton.click();
      await sleep(2000); // Wait 2 seconds after clicking

      // Scroll to bottom after loading more
      await categoryPage.evaluate(() => {
        const body = document.body;
        const html = document.documentElement;
        const height = Math.max(
          body ? body.scrollHeight : 0,
          html ? html.scrollHeight : 0
        );
        if (height > 0) {
          window.scrollTo(0, height);
        }
      });
      await sleep(2000);
    } else {
      loadMoreVisible = false;
    }

    // Check if page height changed (more content loaded)
    const currentHeight = await categoryPage.evaluate(() => {
      const body = document.body;
      const html = document.documentElement;
      return Math.max(
        body ? body.scrollHeight : 0,
        html ? html.scrollHeight : 0
      );
    });

    if (currentHeight === previousHeight) {
      // No more content loaded
      break;
    }
    previousHeight = currentHeight;
  }

  console.log(`    ✅ Content loading complete (${attempts} "Load more" clicks)`);
}

module.exports = {
  performHumanLikeActions,
  handleCloudflare,
  handleBotDetection,
  scrollAndLoadAll
};
