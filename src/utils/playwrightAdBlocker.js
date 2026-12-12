/**
 * Playwright Ad & Popup Blocker
 * Production-ready module to prevent ads, popups, redirects, notifications, and dialogs
 * Works in both headless and headed mode without browser extensions
 */

const fs = require('fs');
const path = require('path');

/**
 * Comprehensive blocklist of ad, tracking, and nuisance domains
 * Categorized for maintainability
 */
const AD_BLOCKLIST = [
  // Google Ads & Analytics
  '*.googleadservices.com',
  '*.googlesyndication.com',
  '*.google-analytics.com',
  '*.googletagmanager.com',
  '*.doubleclick.net',
  '*.gstatic.com/ad*',
  '*.g.doubleclick.net',

  // Facebook & Meta tracking
  '*.facebook.com/tr*',
  '*.facebook.com/plugins/*',
  '*.fbcdn.net/ad*',
  '*.connect.facebook.net',

  // Twitter/X tracking
  '*.twitter.com/i/*',
  '*.twimg.com/ad*',

  // Ad networks
  '*.advertising.com',
  '*.adnxs.com',
  '*.adsystem.com',
  '*.adservicemedia.com',
  '*.amazon-adsystem.com',
  '*.criteo.com',
  '*.outbrain.com',
  '*.taboola.com',
  '*.lijit.com',
  '*.rubiconproject.com',
  '*.pubmatic.com',
  '*.indexww.com',
  '*.advertising.com',

  // Tracking & Analytics
  '*.analytics.com',
  '*.trackalyzer.com',
  '*.statcounter.com',
  '*.hotjar.com',
  '*.heap.com',
  '*.segment.io',
  '*.mixpanel.com',
  '*.amplitude.com',
  '*.fullstory.com',
  '*.mouseflow.com',
  '*.logrocket.com',
  '*.sentry.io/api/*',

  // CDN-hosted scripts often used for ads
  '*.cloudfront.net/ad*',
  '*.cloudflare.com/ad*',
  '*.cdn.jsdelivr.net/npm/*ad*',

  // Common ad/trackers
  '*.pixel.ad*',
  '*.tracking.js',
  '*analytics.js',
  '*tracker.js',
  '/ads/*',
  '/tracking/*',
  '/analytics/*',
  '/pixel/*',
  '/beacon/*',

  // CookieScript cookie consent banner
  '*cookiescript.com',
  '*cookiescript.org',
  '*cdn.cookiescript.com',
  '*.cookie-script.com',
  '*.cookiebot.com',
  '*cookieinformation.com',
  '*cookie-law.com',
  '*onetrust.com',
  '*cookie-consent.com',
  // CookieScript wrapper domains
  '*.cookiescript.net',
  '*.cookiescript.eu',
];

/**
 * Resource types to block for performance and privacy
 */
const BLOCKED_RESOURCE_TYPES = [
  'image',      // Block images (except from same origin)
  'media',      // Block video/audio
  'font',       // Block external fonts
  'websocket',  // Block websockets (often used for tracking)
];

/**
 * Patterns to prevent common popup/spawn methods
 */
const POPUP_BLOCKER_SCRIPTS = `
  // Prevent window.open
  (function() {
    const originalOpen = window.open;
    window.open = function() {
      console.log('[PopupBlocked] Prevented window.open:', arguments);
      return null;
    };
  })();

  // Prevent window.location redirect tricks
  Object.defineProperty(window, 'location', {
    get: function() { return window.location; },
    set: function(url) {
      console.log('[RedirectBlocked] Prevented location change to:', url);
    }
  });

  // Block common popup triggers
  window.addEventListener('beforeunload', function(e) {
    e.preventDefault();
    e.returnValue = '';
    return '';
  });

  // Prevent history manipulation
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;
  history.pushState = function() { console.log('[HistoryBlocked] pushState prevented'); };
  history.replaceState = function() { console.log('[HistoryBlocked] replaceState prevented'); };

  // Block iframe injection
  const originalCreateElement = document.createElement;
  document.createElement = function(tagName) {
    const element = originalCreateElement.call(document, tagName);
    if (tagName.toLowerCase() === 'iframe') {
      element.sandbox = 'allow-scripts allow-same-origin';
      Object.defineProperty(element, 'src', {
        set: function(url) {
          console.log('[IframeBlocked] Prevented iframe load:', url);
        },
        get: function() { return ''; }
      });
    }
    return element;
  };

  // Hide and remove CookieScript cookie consent banner
  (function() {
    const hideCookieBanner = function() {
      // Remove the wrapper element first (contains everything)
      const cookieWrapper = document.getElementById('cookiescript_injected_wrapper');
      if (cookieWrapper) {
        console.log('[CookieBanner] Hiding CookieScript wrapper');
        cookieWrapper.style.display = 'none';
        cookieWrapper.remove();
      }

      // Also remove the inner dialog element (backup)
      const cookieBanner = document.getElementById('cookiescript_injected');
      if (cookieBanner) {
        console.log('[CookieBanner] Hiding CookieScript inner dialog');
        cookieBanner.style.display = 'none';
        cookieBanner.remove();
      }

      // Also hide any overlay/badge elements
      const badge = document.getElementById('cookiescript_badge');
      if (badge) {
        badge.remove();
      }
    };

    // Run immediately
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hideCookieBanner);
    } else {
      hideCookieBanner();
    }

    // Also watch for dynamically added cookie banners
    const observer = new MutationObserver(function(mutations) {
      hideCookieBanner();
    });

    // Start observing when DOM is ready
    if (document.body) {
      observer.observe(document.body, {
        childList: true,
        subtree: true
      });
    }
  })();
`;

/**
 * Dialog auto-dismissal scripts
 */
const DIALOG_BLOCKER_SCRIPTS = `
  // Auto-dismiss alerts
  window.alert = function() {
    console.log('[DialogBlocked] alert prevented:', arguments);
    return undefined;
  };

  // Auto-confirm confirms (return true automatically)
  window.confirm = function() {
    console.log('[DialogBlocked] confirm auto-allowed:', arguments);
    return true;
  };

  // Auto-allow prompts (return empty string)
  window.prompt = function() {
    console.log('[DialogBlocked] prompt prevented:', arguments);
    return '';
  };
`;

/**
 * Permission denial scripts
 */
const PERMISSION_BLOCKER_SCRIPTS = `
  // Block notifications
  const Notification = window.Notification || {};
  Notification.requestPermission = function(callback) {
    console.log('[PermissionBlocked] Notification request denied');
    if (callback) callback('denied');
    return Promise.resolve('denied');
  };

  // Block geolocation
  navigator.geolocation.getCurrentPosition = function(success, error, options) {
    console.log('[PermissionBlocked] Geolocation request denied');
    if (error) setTimeout(() => error({ code: 1, message: 'Location access denied' }), 0);
    return {};
  };
  navigator.geolocation.watchPosition = function() { return 0; };

  // Block other permissions
  const originalQuery = navigator.permissions.query;
  navigator.permissions.query = function(descriptor) {
    return Promise.resolve({ state: 'denied', onchange: null });
  };
`;

/**
 * URL pattern matcher for blocklist
 */
function matchesBlocklist(url) {
  if (!url) return false;

  const urlLower = url.toLowerCase();

  // Check against blocklist patterns
  for (const pattern of AD_BLOCKLIST) {
    if (pattern.includes('*')) {
      // Wildcard matching
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
      if (regex.test(urlLower)) {
        return true;
      }
    } else {
      // Exact string matching
      if (urlLower.includes(pattern)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Setup route interception for ad blocking
 */
function setupRouteInterception(page) {
  // Intercept network requests
  page.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    const resourceType = request.resourceType();

    // Allow same-origin requests
    const frameUrl = request.frame()?.url || '';
    const urlObj = new URL(url);
    const frameObj = new URL(frameUrl);
    const sameOrigin = urlObj.origin === frameObj.origin;

    // Block ads and tracking from blocklist
    if (matchesBlocklist(url)) {
      await route.abort();
      return;
    }

    // Block certain resource types (except same-origin)
    if (BLOCKED_RESOURCE_TYPES.includes(resourceType) && !sameOrigin) {
      await route.abort();
      return;
    }

    // Allow all other requests
    await route.continue();
  });
}

/**
 * Initialize page with anti-blocking scripts
 */
async function initPageWithBlocking(page, context) {
  // Setup route interception before any navigation
  setupRouteInterception(page);

  // Combine all blocking scripts
  const combinedScripts = POPUP_BLOCKER_SCRIPTS + '\n' + DIALOG_BLOCKER_SCRIPTS + '\n' + PERMISSION_BLOCKER_SCRIPTS;

  // Inject all blocking scripts into the page
  await page.addInitScript({
    content: combinedScripts
  });

  // Setup dialog auto-dismiss handlers
  page.on('dialog', async (dialog) => {
    console.log(`[DialogAutoDismiss] Dismissing ${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });

  // Block new window/popup attempts
  page.on('popup', async (popup) => {
    console.log('[PopupBlocked] Preventing popup window');
    await popup.close();
  });

  // Setup request interception for common tracking patterns (additional layer)
  page.route('**/*', (route) => {
    const url = route.request().url();

    // Block common tracking endpoints
    if (url.includes('/analytics') ||
        url.includes('/tracking') ||
        url.includes('/telemetry') ||
        url.includes('/pixel') ||
        url.includes('/beacon')) {
      route.abort();
      return;
    }

    route.continue();
  });
}

/**
 * Configure browser context with anti-tracking settings
 */
function getAntiTrackingContextOptions(baseOptions = {}) {
  return {
    ...baseOptions,
    // Disable geolocation and notifications
    permissions: [],
    geolocation: { longitude: 0, latitude: 0 },
    locale: 'en-US',
    timezoneId: 'America/New_York',
    // Block third-party cookies
    storageState: {
      cookies: [],
      origins: []
    },
    // Extra HTTP headers to reduce tracking
    extraHTTPHeaders: {
      'Accept-Language': 'en-US,en;q=0.9',
      'DNT': '1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Sec-Fetch-User': '?1',
    },
  };
}

/**
 * Configure browser launch with anti-detection settings
 */
function getAntiDetectionLaunchOptions(baseOptions = {}) {
  return {
    ...baseOptions,
    args: [
      // Disable various detection and nuisance features
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
      '--disable-infobars',
      '--disable-notifications',
      '--disable-popup-blocking',
      '--disable-save-password-bubble',
      '--disable-translate',
      '--disable-web-security',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-network-logging',
      '--disable-backgrounding-occluded',
      '--disable-renderer-backgrounding',
      '--disable-features=BlinkGenPropertyTrees',
      '--disable-features=IsolateOrigins,site-per-process',
      '--disable-features=VizDisplayCompositor',
      '--enable-features=NetworkService,NetworkServiceInProcess',
      // Block common trackers at browser level
      '--host-resolver-rules=MAP *.googlesyndication.com 127.0.0.1,MAP *.doubleclick.net 127.0.0.1,MAP *.facebook.com/tr 127.0.0.1',
      // Disable images/media for faster loading (optional, comment out if needed)
      // '--blink-settings=imagesEnabled=false',
    ],
  };
}

module.exports = {
  setupRouteInterception,
  initPageWithBlocking,
  getAntiTrackingContextOptions,
  getAntiDetectionLaunchOptions,
  AD_BLOCKLIST,
  BLOCKED_RESOURCE_TYPES,
};
