const { google } = require('googleapis');
const { getGoogleTokens, saveGoogleTokens } = require('./supabase');
require('dotenv').config();

function getOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

function getAuthUrl() {
  const oauth2Client = getOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/calendar'],
    prompt: 'consent',
  });
}

async function getAuthedClient() {
  const oauth2Client = getOAuth2Client();
  const tokens = await getGoogleTokens();

  if (!tokens || !tokens.refresh_token) {
    throw new Error('Google Calendar not connected. Visit /auth/google to connect.');
  }

  oauth2Client.setCredentials({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expiry_date: tokens.expiry_date,
  });

  // Auto-refresh if needed
  oauth2Client.on('tokens', async (newTokens) => {
    await saveGoogleTokens({ ...tokens, ...newTokens });
  });

  return oauth2Client;
}

async function exchangeCode(code) {
  const oauth2Client = getOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);
  await saveGoogleTokens(tokens);
  return tokens;
}

// Get events for a date range
async function getEvents(startDate, endDate) {
  const auth = await getAuthedClient();
  const calendar = google.calendar({ version: 'v3', auth });

  const res = await calendar.events.list({
    calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
    timeMin: startDate.toISOString(),
    timeMax: endDate.toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 20,
  });

  return (res.data.items || []).map(e => ({
    id: e.id,
    title: e.summary,
    start: e.start.dateTime || e.start.date,
    end: e.end.dateTime || e.end.date,
    location: e.location || null,
    description: e.description || null,
  }));
}

// Create a new event
async function createEvent(title, startISO, endISO, description = null, location = null) {
  const auth = await getAuthedClient();
  const calendar = google.calendar({ version: 'v3', auth });

  const event = {
    summary: title,
    start: { dateTime: startISO, timeZone: 'Asia/Jerusalem' },
    end: { dateTime: endISO, timeZone: 'Asia/Jerusalem' },
  };
  if (description) event.description = description;
  if (location) event.location = location;

  const res = await calendar.events.insert({
    calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
    resource: event,
  });

  return res.data;
}

// Get today's events
async function getTodayEvents() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  return getEvents(start, end);
}

// Get events for the next N days
async function getUpcomingEvents(days = 7) {
  const start = new Date();
  const end = new Date();
  end.setDate(end.getDate() + days);
  return getEvents(start, end);
}

module.exports = { getAuthUrl, exchangeCode, getEvents, createEvent, getTodayEvents, getUpcomingEvents };
