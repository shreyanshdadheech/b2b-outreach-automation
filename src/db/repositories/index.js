/**
 * Repository Index
 * Exports all repositories for easy importing
 */

const emailLeads = require('./emailLeads');
const whatsappLeads = require('./whatsappLeads');
const campaigns = require('./campaigns');
const sequences = require('./sequences');
const mailboxes = require('./mailboxes');
const systemState = require('./systemState');
const processedUrls = require('./processedUrls');
const checkpoints = require('./checkpoints');
const sendLogs = require('./sendLogs');
const discardLog = require('./discardLog');
const webhookEvents = require('./webhookEvents');

module.exports = {
  emailLeads,
  whatsappLeads,
  campaigns,
  sequences,
  mailboxes,
  systemState,
  processedUrls,
  checkpoints,
  sendLogs,
  discardLog,
  webhookEvents
};
