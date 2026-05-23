const axios = require('axios');
require('dotenv').config();

const BASE_URL = `https://api.green-api.com/waInstance${process.env.GREEN_API_ID}`;
const TOKEN = process.env.GREEN_API_TOKEN;

function formatNumber(number) {
  // Convert whatsapp:+972XXXXXXXXX or +972XXXXXXXXX to 972XXXXXXXXX@c.us
  return number
    .replace('whatsapp:', '')
    .replace('+', '')
    .replace(/-/g, '') + '@c.us';
}

async function sendMessage(to, body) {
  try {
    const chatId = to.includes('@c.us') ? to : formatNumber(to);
    await axios.post(`${BASE_URL}/sendMessage/${TOKEN}`, {
      chatId,
      message: body,
    });
  } catch (err) {
    console.error('Green API send error:', err.response?.data || err.message);
  }
}

async function sendToOwner(body) {
  const ownerNumber = process.env.OWNER_PHONE
    .replace('whatsapp:', '')
    .replace('+', '') + '@c.us';
  return sendMessage(ownerNumber, body);
}

async function sendToNumber(number, body) {
  return sendMessage(number, body);
}

module.exports = { sendMessage, sendToOwner, sendToNumber };
