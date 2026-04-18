const cron = require('node-cron');
const { sendToOwner, sendToNumber } = require('../services/twilio');
const { getTodayEvents, getUpcomingEvents } = require('../services/google');
const {
  getShoppingList, getTasks, getExpenses,
  getPendingReminders, markReminderSent, getCurrentLocation
} = require('../services/supabase');
const { getFrequencySuggestions } = require('../utils/shopping');

// -------------------------------------------------------
// Morning briefing — 7:00 AM every day
// -------------------------------------------------------
async function sendMorningBriefing() {
  console.log('🌅 Sending morning briefing...');
  const lines = ['☀️ *Good morning, Uri!*\n'];

  // Today's calendar
  try {
    const events = await getTodayEvents();
    if (events.length > 0) {
      lines.push('📅 *Today\'s calendar:*');
      events.forEach(e => {
        const time = new Date(e.start).toLocaleTimeString('he-IL', {
          timeZone: 'Asia/Jerusalem',
          hour: '2-digit',
          minute: '2-digit',
        });
        lines.push(`• ${time} — ${e.title}${e.location ? ' @ ' + e.location : ''}`);
      });
      lines.push('');
    }
  } catch (e) {
    // Calendar not connected — skip silently
  }

  // Shopping list
  const shoppingItems = await getShoppingList();
  if (shoppingItems.length > 0) {
    lines.push(`🛒 *Shopping list* (${shoppingItems.length} items):`);
    shoppingItems.forEach((item, i) => {
      lines.push(`${i + 1}. ${item.name}${item.quantity ? ' — ' + item.quantity : ''}`);
    });
    lines.push('');
  }

  // Shopping suggestions
  const suggestions = await getFrequencySuggestions();
  if (suggestions.length > 0) {
    lines.push('💡 *Might be running low:*');
    suggestions.slice(0, 3).forEach(s => {
      lines.push(`• ${s.name} (${s.reason})`);
    });
    lines.push('');
  }

  // Open tasks
  const tasks = await getTasks();
  if (tasks.length > 0) {
    lines.push(`✅ *Open tasks* (${tasks.length}):`);
    tasks.slice(0, 4).forEach((t, i) => {
      const due = t.due_at ? ` — due ${new Date(t.due_at).toLocaleDateString('en-IL')}` : '';
      lines.push(`${i + 1}. ${t.text}${due}`);
    });
    if (tasks.length > 4) lines.push(`...and ${tasks.length - 4} more`);
  }

  await sendToOwner(lines.join('\n'));
  console.log('✅ Morning briefing sent');
}

// -------------------------------------------------------
// Weekly expense summary — Sunday 10:00 AM
// -------------------------------------------------------
async function sendWeeklyExpenseSummary() {
  const expenses = await getExpenses(7);
  if (expenses.length === 0) return;

  const byCategory = {};
  expenses.forEach(e => {
    byCategory[e.category] = (byCategory[e.category] || 0) + parseFloat(e.amount);
  });
  const total = Object.values(byCategory).reduce((a, b) => a + b, 0);

  const lines = ['📊 *Weekly expenses:*'];
  Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .forEach(([cat, amt]) => lines.push(`• ${cat}: ₪${amt.toFixed(0)}`));
  lines.push(`\n*Total: ₪${total.toFixed(0)}*`);

  await sendToOwner(lines.join('\n'));
}

// -------------------------------------------------------
// Time-based reminder checker — every minute
// -------------------------------------------------------
async function checkTimeReminders() {
  const reminders = await getPendingReminders();
  const now = new Date();

  for (const r of reminders) {
    if (r.trigger_type !== 'time' || !r.trigger_time) continue;
    const triggerTime = new Date(r.trigger_time);
    if (triggerTime <= now) {
      await sendToOwner(`⏰ *Reminder:* ${r.text}`);
      await markReminderSent(r.id);
    }
  }
}

// -------------------------------------------------------
// Register all cron jobs
// -------------------------------------------------------
function startSchedulers() {
  // Morning briefing — 7:00 AM every day (Israel time = UTC+3)
  cron.schedule('0 4 * * *', sendMorningBriefing, { timezone: 'Asia/Jerusalem' });

  // Weekly expense summary — Sunday 10:00 AM
  cron.schedule('0 10 * * 0', sendWeeklyExpenseSummary, { timezone: 'Asia/Jerusalem' });

  // Reminder checker — every minute
  cron.schedule('* * * * *', checkTimeReminders);

  console.log('⏰ Schedulers started');
}

module.exports = { startSchedulers, sendMorningBriefing };
