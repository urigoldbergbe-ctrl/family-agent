const twilio = require('twilio');
require('dotenv').config();

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

async function sendMessage(to, body) {
  try {
    await client.messages.create({
      from: process.env.TWILIO_WHATSAPP_NUMBER,
      to,
      body,
    });
  } catch (err) {
    console.error('Twilio send error:', err.message);
  }
}

// Send to owner's personal chat
async function sendToOwner(body) {
  return sendMessage(process.env.OWNER_PHONE, body);
}

// Send to a specific number (family member or group)
async function sendToNumber(number, body) {
  const to = number.startsWith('whatsapp:') ? number : `whatsapp:${number}`;
  return sendMessage(to, body);
}

module.exports = { sendMessage, sendToOwner, sendToNumber };
