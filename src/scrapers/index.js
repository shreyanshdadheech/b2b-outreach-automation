/**
 * Central export point for all scrapers
 * Organized by type (whatsapp/email)
 */

// WhatsApp Scrapers
const KuwaitLocalScraper = require('./whatsapp/kuwaitLocal.js');
const YellowPagesKuwaitScraper = require('./whatsapp/yellowPagesKuwait.js');
const YellowUAEScraper = require('./whatsapp/yellowUAE.js');
const YellowPagesUAEScraper = require('./whatsapp/yellowPagesUAE.js');
const YellowPagesQatarScraper = require('./whatsapp/yellowPagesQatar.js');
const YellowPagesBahrainScraper = require('./whatsapp/yellowPagesBahrain.js');
const ArabLocalSaudiScraper = require('./whatsapp/arabLocalSaudi.js');
const ArabLocalUAEScraper = require('./whatsapp/arabLocalUAE.js');
const QatarYPScraper = require('./whatsapp/qatarYP.js');
const OmanYPScraper = require('./whatsapp/omanYP.js');

// Email Scrapers
const EuropagesScraper = require('./email/europagesUK.js');

// Export by type
module.exports = {
  // All scrapers
  all: {
    KuwaitLocalScraper,
    YellowPagesKuwaitScraper,
    YellowUAEScraper,
    YellowPagesUAEScraper,
    YellowPagesQatarScraper,
    YellowPagesBahrainScraper,
    ArabLocalSaudiScraper,
    ArabLocalUAEScraper,
    QatarYPScraper,
    OmanYPScraper,
    EuropagesScraper
  },

  // WhatsApp scrapers
  whatsapp: {
    KuwaitLocalScraper,
    YellowPagesKuwaitScraper,
    YellowUAEScraper,
    YellowPagesUAEScraper,
    YellowPagesQatarScraper,
    YellowPagesBahrainScraper,
    ArabLocalSaudiScraper,
    ArabLocalUAEScraper,
    QatarYPScraper,
    OmanYPScraper
  },

  // Email scrapers
  email: {
    EuropagesScraper
  },

  // Map by source key for dynamic lookup
  byKey: {
    kuwaitlocal: KuwaitLocalScraper,
    yellowpageskuwait: YellowPagesKuwaitScraper,
    yellouae: YellowUAEScraper,
    yellowpagesuae: YellowPagesUAEScraper,
    yellowpagesqatar: YellowPagesQatarScraper,
    yellowpagesbahrain: YellowPagesBahrainScraper,
    arablocalsaudi: ArabLocalSaudiScraper,
    arablocaluae: ArabLocalUAEScraper,
    qataryp: QatarYPScraper,
    omanyp: OmanYPScraper,
    europagesuk: EuropagesScraper
  }
};
