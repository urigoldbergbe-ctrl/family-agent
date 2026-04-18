const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// ---------- Conversation history ----------

async function getHistory(conversationId, limit = 12) {
  const { data } = await supabase
    .from('messages')
    .select('role, content, sender_name')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data || []).reverse();
}

async function saveMessage(conversationId, role, content, senderName = null) {
  await supabase.from('messages').insert({
    conversation_id: conversationId,
    role,
    content,
    sender_name: senderName,
  });
}

// ---------- Location ----------

async function updateLocation(lat, lng, placeName) {
  await supabase
    .from('user_location')
    .update({ lat, lng, place_name: placeName, updated_at: new Date().toISOString() })
    .eq('id', 1);
}

async function getCurrentLocation() {
  const { data } = await supabase
    .from('user_location')
    .select('*')
    .eq('id', 1)
    .single();
  return data;
}

async function getKnownPlaces() {
  const { data } = await supabase.from('known_places').select('*');
  return data || [];
}

// ---------- Shopping ----------

async function getShoppingList() {
  const { data } = await supabase
    .from('shopping_items')
    .select('*')
    .eq('is_bought', false)
    .order('added_at', { ascending: true });
  return data || [];
}

async function addShoppingItem(name, quantity = null, addedBy = 'owner') {
  const { data } = await supabase
    .from('shopping_items')
    .insert({ name, quantity, added_by: addedBy })
    .select()
    .single();
  return data;
}

async function removeShoppingItem(nameOrId) {
  // Try by id first, then by name (case-insensitive)
  const { data: byId } = await supabase
    .from('shopping_items')
    .delete()
    .eq('id', nameOrId)
    .eq('is_bought', false)
    .select();

  if (byId && byId.length > 0) return byId;

  const { data: byName } = await supabase
    .from('shopping_items')
    .delete()
    .ilike('name', nameOrId)
    .eq('is_bought', false)
    .select();
  return byName;
}

async function markItemsBought(itemIds) {
  const sessionId = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

  // Fetch item details before marking
  const { data: items } = await supabase
    .from('shopping_items')
    .select('name, quantity')
    .in('id', itemIds);

  // Mark bought
  await supabase
    .from('shopping_items')
    .update({ is_bought: true, bought_at: new Date().toISOString() })
    .in('id', itemIds);

  // Archive to history
  if (items && items.length > 0) {
    await supabase.from('shopping_history').insert(
      items.map(i => ({ name: i.name, quantity: i.quantity, session_id: sessionId }))
    );
  }
}

async function markAllBought() {
  const list = await getShoppingList();
  if (list.length === 0) return 0;
  await markItemsBought(list.map(i => i.id));
  return list.length;
}

async function getShoppingHistory(days = 90) {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const { data } = await supabase
    .from('shopping_history')
    .select('*')
    .gte('bought_at', since.toISOString())
    .order('bought_at', { ascending: false });
  return data || [];
}

// ---------- Tasks ----------

async function getTasks(includeCompleted = false) {
  let q = supabase.from('tasks').select('*').order('created_at', { ascending: false });
  if (!includeCompleted) q = q.eq('is_completed', false);
  const { data } = await q;
  return data || [];
}

async function addTask(text, dueAt = null, createdBy = 'owner') {
  const { data } = await supabase
    .from('tasks')
    .insert({ text, due_at: dueAt, created_by: createdBy })
    .select()
    .single();
  return data;
}

async function completeTask(taskId) {
  await supabase
    .from('tasks')
    .update({ is_completed: true, completed_at: new Date().toISOString() })
    .eq('id', taskId);
}

// ---------- Notes ----------

async function addNote(text, tag = 'general', createdBy = 'owner') {
  const { data } = await supabase
    .from('notes')
    .insert({ text, tag, created_by: createdBy })
    .select()
    .single();
  return data;
}

async function getNotes(tag = null) {
  let q = supabase.from('notes').select('*').order('created_at', { ascending: false });
  if (tag) q = q.eq('tag', tag);
  const { data } = await q;
  return data || [];
}

// ---------- Expenses ----------

async function logExpense(amount, category, description) {
  const { data } = await supabase
    .from('expenses')
    .insert({ amount, category, description })
    .select()
    .single();
  return data;
}

async function getExpenses(days = 30) {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const { data } = await supabase
    .from('expenses')
    .select('*')
    .gte('logged_at', since.toISOString())
    .order('logged_at', { ascending: false });
  return data || [];
}

// ---------- Reminders ----------

async function addReminder(text, triggerType, triggerTime = null, triggerPlace = null) {
  const { data } = await supabase
    .from('reminders')
    .insert({ text, trigger_type: triggerType, trigger_time: triggerTime, trigger_place: triggerPlace })
    .select()
    .single();
  return data;
}

async function getPendingReminders() {
  const { data } = await supabase
    .from('reminders')
    .select('*')
    .eq('sent', false);
  return data || [];
}

async function markReminderSent(id) {
  await supabase.from('reminders').update({ sent: true }).eq('id', id);
}

// ---------- Google tokens ----------

async function getGoogleTokens() {
  const { data } = await supabase.from('google_tokens').select('*').eq('id', 1).single();
  return data;
}

async function saveGoogleTokens(tokens) {
  await supabase.from('google_tokens').update({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || undefined,
    expiry_date: tokens.expiry_date,
    updated_at: new Date().toISOString(),
  }).eq('id', 1);
}

module.exports = {
  supabase,
  getHistory, saveMessage,
  updateLocation, getCurrentLocation, getKnownPlaces,
  getShoppingList, addShoppingItem, removeShoppingItem,
  markItemsBought, markAllBought, getShoppingHistory,
  getTasks, addTask, completeTask,
  addNote, getNotes,
  logExpense, getExpenses,
  addReminder, getPendingReminders, markReminderSent,
  getGoogleTokens, saveGoogleTokens,
};
