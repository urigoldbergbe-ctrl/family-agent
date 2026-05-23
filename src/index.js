require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const { processMessage } = require('./agent');
const { handleLocationUpdate } = require('./utils/location');
const { getAllSuggestions, formatSuggestionsMessage } = require('./utils/shopping');
const { getShoppingList } = require('./services/supabase');
const { sendToOwner, sendToNumber } = require('./services/twilio');
const { getAuthUrl, exchangeCode } = require('./services/google');
const { startSchedulers } = require('./schedulers/cron');

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// -------------------------------------------------------
// Green API webhook
// -------------------------------------------------------
app.post('/webhook', async (req, res) => {
  res.status(200).json({ status: 'ok' });

  const body = req.body;
  if (!body || !body.typeWebhook) return;

  // Only handle incoming messages
  if (body.typeWebhook !== 'incomingMessageReceived') return;

  const chatId = body.senderData?.chatId;
  const senderName = body.senderData?.senderName || null;
  const messageData = body.messageData;

  if (!chatId || !messageData) return;

  const isOwner = chatId === process.env.OWNER_PHONE
    .replace('whatsapp:', '').replace('+', '') + '@c.us';
  const isGroup = chatId.includes('@g.us');
  const groupName = isGroup ? chatId : null;

  // Handle location messages
  if (messageData.typeMessage === 'locationMessage') {
    const lat = messageData.locationMessageData?.latitude;
    const lng = messageData.locationMessageData?.longitude;
    if (lat && lng) {
      await handleIncomingLocation(lat, lng, chatId, isOwner, senderName);
    }
    return;
  }

  // Handle text messages
  if (messageData.typeMessage !== 'textMessage') return;
  const text = messageData.textMessageData?.textMessage;
  if (!text || !text.trim()) return;

  console.log(`📨 [${chatId}] ${senderName || ''}: ${text.trim()}`);

  try {
    const reply = await processMessage({
      conversationId: chatId,
      body: text.trim(),
      senderName,
      isGroup,
      groupName,
    });
    if (reply) await sendToNumber(chatId, reply);
  } catch (err) {
    console.error('Agent error:', err);
    if (isOwner) await sendToOwner(`⚠️ Agent error: ${err.message}`);
  }
});

// -------------------------------------------------------
// iOS Shortcut location endpoint
// -------------------------------------------------------
app.post('/location', async (req, res) => {
  const { lat, lng, secret } = req.body;
  if (secret !== process.env.LOCATION_SECRET) return res.status(401).json({ error: 'Unauthorized' });
  if (!lat || !lng) return res.status(400).json({ error: 'lat and lng required' });
  await handleIncomingLocation(parseFloat(lat), parseFloat(lng), process.env.OWNER_PHONE, true, 'Uri');
  res.json({ ok: true });
});

// -------------------------------------------------------
// Shared location handler
// -------------------------------------------------------
async function handleIncomingLocation(lat, lng, from, isOwner, senderName) {
  const { arrived, place } = await handleLocationUpdate(lat, lng);
  if (!arrived || !place) return;
  console.log(`📍 ${senderName || 'Owner'} arrived at: ${place.name}`);
  if (place.notify_family && isOwner) {
    const [list, suggestions] = await Promise.all([getShoppingList(), getAllSuggestions()]);
    const lines = [`📍 *You're at ${place.name}*\n`];
    if (list.length > 0) {
      lines.push('🛒 *Shopping list:*');
      list.forEach((item, i) => {
        lines.push(`${i + 1}. ${item.name}${item.quantity ? ' (' + item.quantity + ')' : ''}`);
      });
    } else {
      lines.push('Shopping list is empty.');
    }
    const suggestionMsg = formatSuggestionsMessage(suggestions);
    if (suggestionMsg) { lines.push(''); lines.push(suggestionMsg); }
    await sendToNumber(from, lines.join('\n'));
  }
}

// -------------------------------------------------------
// Google OAuth
// -------------------------------------------------------
app.get('/auth/google', (req, res) => res.redirect(getAuthUrl()));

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

app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

app.get('/debug/briefing', async (req, res) => {
  const { sendMorningBriefing } = require('./schedulers/cron');
  await sendMorningBriefing();
  res.json({ ok: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🤖 Family Agent running on port ${PORT}`);
  console.log(`📱 Webhook: ${process.env.BASE_URL}/webhook`);
  console.log(`📅 Google auth: ${process.env.BASE_URL}/auth/google\n`);
  startSchedulers();
});

module.exports = app;
