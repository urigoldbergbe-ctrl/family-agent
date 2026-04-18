const { getShoppingHistory, getShoppingList } = require('../services/supabase');

// -------------------------------------------------------
// Frequency-based suggestions
// "You usually buy milk every 5 days — it's been 7 days"
// -------------------------------------------------------
async function getFrequencySuggestions() {
  const history = await getShoppingHistory(180); // last 6 months
  const currentList = await getShoppingList();
  const currentNames = new Set(currentList.map(i => i.name.toLowerCase()));

  // Group by item name
  const byItem = {};
  history.forEach(item => {
    const key = item.name.toLowerCase().trim();
    if (!byItem[key]) byItem[key] = [];
    byItem[key].push(new Date(item.bought_at));
  });

  const now = new Date();
  const suggestions = [];

  for (const [name, dates] of Object.entries(byItem)) {
    // Skip items already on the list
    if (currentNames.has(name)) continue;
    // Need at least 2 purchases to calculate a cycle
    if (dates.length < 2) continue;

    // Sort descending
    dates.sort((a, b) => b - a);

    // Average gap between purchases (in days)
    const gaps = [];
    for (let i = 0; i < dates.length - 1; i++) {
      gaps.push((dates[i] - dates[i + 1]) / 86400000);
    }
    const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;

    // Days since last purchase
    const daysSinceLast = (now - dates[0]) / 86400000;

    // Suggest if we're at or past 90% of the average cycle
    if (daysSinceLast >= avgGap * 0.9) {
      suggestions.push({
        name,
        avgGapDays: Math.round(avgGap),
        daysSinceLast: Math.round(daysSinceLast),
        overdueBy: Math.round(daysSinceLast - avgGap),
        confidence: Math.min(daysSinceLast / avgGap, 2.0),
        reason: `usually every ${Math.round(avgGap)} days, last bought ${Math.round(daysSinceLast)} days ago`,
      });
    }
  }

  // Sort by most overdue first
  return suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 6);
}

// -------------------------------------------------------
// Basket / co-occurrence suggestions
// "You usually buy rice and lemons when you buy chicken"
// -------------------------------------------------------
async function getBasketSuggestions(triggerItems = null) {
  const history = await getShoppingHistory(180);
  const currentList = await getShoppingList();
  const currentNames = new Set(currentList.map(i => i.name.toLowerCase()));

  // Use current list as trigger if not specified
  const triggers = triggerItems
    ? new Set(triggerItems.map(i => i.toLowerCase()))
    : new Set(currentList.map(i => i.name.toLowerCase()));

  if (triggers.size === 0) return [];

  // Group history into sessions
  const sessions = {};
  history.forEach(item => {
    const sid = item.session_id || item.bought_at.split('T')[0];
    if (!sessions[sid]) sessions[sid] = new Set();
    sessions[sid].add(item.name.toLowerCase().trim());
  });

  // Count co-occurrences with trigger items
  const coCount = {};
  const sessionList = Object.values(sessions);

  triggers.forEach(trigger => {
    sessionList.forEach(sessionItems => {
      if (!sessionItems.has(trigger)) return;
      sessionItems.forEach(other => {
        if (triggers.has(other) || currentNames.has(other)) return;
        coCount[other] = (coCount[other] || 0) + 1;
      });
    });
  });

  // Only suggest items that co-occurred 2+ times
  return Object.entries(coCount)
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, count]) => ({ name, count, reason: `added together ${count} times before` }));
}

// -------------------------------------------------------
// Combined suggestion object — what the agent tool returns
// -------------------------------------------------------
async function getAllSuggestions() {
  const [frequency, basket] = await Promise.all([
    getFrequencySuggestions(),
    getBasketSuggestions(),
  ]);
  return { frequency, basket };
}

// Format suggestions as a readable WhatsApp message
function formatSuggestionsMessage(suggestions) {
  const lines = [];

  if (suggestions.frequency.length > 0) {
    lines.push('📊 *Based on your buying cycle:*');
    suggestions.frequency.forEach((s, i) => {
      lines.push(`${i + 1}. ${s.name} — ${s.reason}`);
    });
  }

  if (suggestions.basket.length > 0) {
    lines.push('');
    lines.push('🛒 *Usually bought together with your current list:*');
    suggestions.basket.forEach((s, i) => {
      const n = (suggestions.frequency.length || 0) + i + 1;
      lines.push(`${n}. ${s.name} — ${s.reason}`);
    });
  }

  if (lines.length === 0) return null;

  lines.push('');
  lines.push('Reply with item numbers to add them, or ignore to skip.');
  return lines.join('\n');
}

module.exports = { getFrequencySuggestions, getBasketSuggestions, getAllSuggestions, formatSuggestionsMessage };
