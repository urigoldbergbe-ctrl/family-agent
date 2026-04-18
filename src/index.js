require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const { processMessage } = require('./agent');
const { handleLocationUpdate } = require('./utils/location');
const { getAllSuggestions, formatSuggestionsMessage } = require('./utils/shopping');
const { getShoppingList, getPendingReminders, markReminderSent, getKnownPlaces } = require('./services/supabase');
const { sendToOwner, sendToNumber } = require('./services/twilio');
const { getAuthUrl, exchangeCode } = require('./services/google');
const { startSchedulers } = require('./schedulers/cron');

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// -------------------------------------------------------
// Twilio WhatsApp webhook — all incoming messages
// -------------------------------------------------------
app.post('/webhook', async (req, res) => {
  // Acknowledge Twilio immediately (must respond < 15s)
  res.status(200).send('<Response></Response>');

  const {
    From: from,
    Body: body,
    ProfileName: senderName,
    Latitude: lat,
    Longitude: lng,
    NumMedia: numMedia,
  } = req.body;

  if (!from) return;

  const isOwner = from === process.env.OWNER_PHONE;
  const isGroup = from.includes('g.us') || (process.env.FAMILY_GROUP_IDS || '').split(',').includes(from);

  // ----- Handle location shares -----
  if (lat && lng) {
    await handleIncomingLocation(parseFloat(lat), parseFloat(lng), from, isOwner, senderName);
    return;
  }

  // ----- Handle text messages -----
  if (!body || !body.trim()) return;

  console.log(`📨 [${from}] ${senderName || ''}: ${body.trim()}`);

  try {
    const reply = await processMessage({
      conversationId: from,
      body: body.trim(),
      senderName: senderName || null,
      isGroup,
      groupName: isGroup ? from : null,
    });

    if (reply) {
      await sendToNumber(from, reply);
    }
  } catch (err) {
    console.error('Agent error:', err);
    if (isOwner) {
      await sendToOwner(`⚠️ Agent error: ${err.message}`);
    }
  }
});

// -------------------------------------------------------
// iOS Shortcut location endpoint
// POST /location with body: { lat, lng, secret }
// -------------------------------------------------------
app.post('/location', async (req, res) => {
  const { lat, lng, secret } = req.body;

  if (secret !== process.env.LOCATION_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (!lat || !lng) {
    return res.status(400).json({ error: 'lat and lng required' });
  }

  await handleIncomingLocation(parseFloat(lat), parseFloat(lng), process.env.OWNER_PHONE, true, 'Uri');
  res.json({ ok: true });
});

// -------------------------------------------------------
// Location handler (shared by both Twilio and iOS Shortcut)
// -------------------------------------------------------
async function handleIncomingLocation(lat, lng, from, isOwner, senderName) {
  const { arrived, place } = await handleLocationUpdate(lat, lng);

  if (!arrived || !place) return;

  console.log(`📍 ${senderName || 'Owner'} arrived at: ${place.name}`);

  // If it's a store and notify_family is set — show the list + suggestions
  if (place.notify_family && isOwner) {
    const [list, suggestions] = await Promise.all([
      getShoppingList(),
      getAllSuggestions(),
    ]);

    const lines = [`📍 *You're at ${place.name}*\n`];

    if (list.length > 0) {
      lines.push('🛒 *Shopping list:*');
      list.forEach((item, i) => {
        lines.push(`${i + 1}. ${item.name}${item.quantity ? ' (' + item.quantity + ')' : ''}`);
      });
    } else {
      lines.push('Shopping list is empty.');
    }

    // Append smart suggestions
    const suggestionMsg = formatSuggestionsMessage(suggestions);
    if (suggestionMsg) {
      lines.push('');
      lines.push(suggestionMsg);
    }

    await sendToNumber(from, lines.join('\n'));
  }
}

// -------------------------------------------------------
// Google OAuth endpoints
// -------------------------------------------------------
app.get('/auth/google', (req, res) => {
  const url = getAuthUrl();
  res.redirect(url);
});

app.get('/auth/google/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error) return res.send(`Auth error: ${error}`);
  try {
    await exchangeCode(code);
    res.send('✅ Google Calendar connected! You can close this tab.');
  } catch (err) {
    res.send(`Error: ${err.message}`);
  }
});

// -------------------------------------------------------
// Health check
// -------------------------------------------------------
app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

// -------------------------------------------------------
// Debug endpoint — manually trigger morning briefing
// -------------------------------------------------------
app.get('/debug/briefing', async (req, res) => {
  const { sendMorningBriefing } = require('./schedulers/cron');
  await sendMorningBriefing();
  res.json({ ok: true });
});

// -------------------------------------------------------
// Start server
// -------------------------------------------------------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🤖 Family Agent running on port ${PORT}`);
  console.log(`📱 Twilio webhook: ${process.env.BASE_URL}/webhook`);
  console.log(`📍 Location webhook: ${process.env.BASE_URL}/location`);
  console.log(`📅 Google auth: ${process.env.BASE_URL}/auth/google\n`);
  startSchedulers();
});

module.exports = app;
