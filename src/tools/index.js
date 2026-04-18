const db = require('../services/supabase');
const google = require('../services/google');
const { getAllSuggestions } = require('../utils/shopping');
const { sendToOwner, sendToNumber } = require('../services/twilio');

const TOOL_DEFINITIONS = [
  {
    name: 'get_shopping_list',
    description: 'Get the current shopping list with all pending items.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'add_shopping_items',
    description: 'Add one or more items to the shopping list.',
    input_schema: {
      type: 'object',
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              quantity: { type: 'string' },
              added_by: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'remove_shopping_item',
    description: 'Remove an item from the shopping list by name.',
    input_schema: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' } },
    },
  },
  {
    name: 'mark_shopping_done',
    description: 'Mark all current shopping list items as bought and archive them to history.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_shopping_suggestions',
    description: 'Get AI-powered shopping suggestions based on purchase history.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_calendar_events',
    description: 'Get upcoming calendar events.',
    input_schema: {
      type: 'object',
      properties: {
        days_ahead: { type: 'number', description: 'How many days ahead to look. Default 7.' },
      },
    },
  },
  {
    name: 'create_calendar_event',
    description: 'Create a new event in Google Calendar.',
    input_schema: {
      type: 'object',
      required: ['title', 'start_iso', 'end_iso'],
      properties: {
        title: { type: 'string' },
        start_iso: { type: 'string' },
        end_iso: { type: 'string' },
        description: { type: 'string' },
        location: { type: 'string' },
      },
    },
  },
  {
    name: 'get_current_location',
    description: "Get the owner's current known location.",
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'add_task',
    description: 'Add a task to the task list.',
    input_schema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string' },
        due_at: { type: 'string' },
      },
    },
  },
  {
    name: 'get_tasks',
    description: 'Get the current open task list.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as completed by its ID.',
    input_schema: {
      type: 'object',
      required: ['task_id'],
      properties: { task_id: { type: 'string' } },
    },
  },
  {
    name: 'save_note',
    description: 'Save a quick note or idea.',
    input_schema: {
      type: 'object',
      required: ['text'],
      properties: {
        text: { type: 'string' },
        tag: { type: 'string' },
      },
    },
  },
  {
    name: 'get_notes',
    description: 'Get saved notes, optionally filtered by tag.',
    input_schema: {
      type: 'object',
      properties: { tag: { type: 'string' } },
    },
  },
  {
    name: 'log_expense',
    description: 'Log an expense.',
    input_schema: {
      type: 'object',
      required: ['amount', 'category'],
      properties: {
        amount: { type: 'number' },
        category: { type: 'string' },
        description: { type: 'string' },
      },
    },
  },
  {
    name: 'get_expense_summary',
    description: 'Get a summary of expenses for the last N days.',
    input_schema: {
      type: 'object',
      properties: { days: { type: 'number' } },
    },
  },
  {
    name: 'set_reminder',
    description: 'Set a reminder at a specific time or when arriving at a known place.',
    input_schema: {
      type: 'object',
      required: ['text', 'trigger_type'],
      properties: {
        text: { type: 'string' },
        trigger_type: { type: 'string', enum: ['time', 'location'] },
        trigger_time: { type: 'string' },
        trigger_place: { type: 'string' },
      },
    },
  },
  {
    name: 'send_family_message',
    description: 'Send a message to the family group or a specific family member.',
    input_schema: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string' },
        to: { type: 'string' },
      },
    },
  },
];

async function executeTool(name, input) {
  try {
    switch (name) {

      case 'get_shopping_list': {
        const items = await db.getShoppingList();
        if (items.length === 0) return 'Shopping list is empty.';
        return items.map((i, idx) =>
          `${idx + 1}. ${i.name}${i.quantity ? ' (' + i.quantity + ')' : ''}${i.added_by !== 'owner' ? ' — added by ' + i.added_by : ''}`
        ).join('\n');
      }

      case 'add_shopping_items': {
        const added = [];
        for (const item of input.items) {
          await db.addShoppingItem(item.name, item.quantity || null, item.added_by || 'owner');
          added.push(item.name);
        }
        return `Added: ${added.join(', ')}`;
      }

      case 'remove_shopping_item': {
        await db.removeShoppingItem(input.name);
        return `Removed "${input.name}" from the list.`;
      }

      case 'mark_shopping_done': {
        const count = await db.markAllBought();
        return `Marked ${count} items as bought and saved to history.`;
      }

      case 'get_shopping_suggestions': {
        const { frequency, basket } = await getAllSuggestions();
        const parts = [];
        if (frequency.length > 0) {
          parts.push('FREQUENCY SUGGESTIONS:\n' + frequency.map(s =>
            `- ${s.name}: ${s.reason}`
          ).join('\n'));
        }
        if (basket.length > 0) {
          parts.push('BASKET SUGGESTIONS:\n' + basket.map(s =>
            `- ${s.name}: ${s.reason}`
          ).join('\n'));
        }
        if (parts.length === 0) return 'No suggestions yet — not enough purchase history.';
        return parts.join('\n\n');
      }

      case 'get_calendar_events': {
        const days = input.days_ahead || 7;
        try {
          const events = await google.getUpcomingEvents(days);
          if (events.length === 0) return `No events in the next ${days} days.`;
          return events.map(e =>
            `• ${e.title} — ${new Date(e.start).toLocaleString('en-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' })}${e.location ? ' @ ' + e.location : ''}`
          ).join('\n');
        } catch (err) {
          return `Calendar error: ${err.message}`;
        }
      }

      case 'create_calendar_event': {
        try {
          await google.createEvent(input.title, input.start_iso, input.end_iso, input.description, input.location);
          return `Created event: "${input.title}" at ${input.start_iso}`;
        } catch (err) {
          return `Calendar error: ${err.message}`;
        }
      }

      case 'get_current_location': {
        const loc = await db.getCurrentLocation();
        if (!loc || !loc.lat) return 'Location unknown.';
        const placeStr = loc.place_name ? `at ${loc.place_name}` : `at coordinates (${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)})`;
        const ago = loc.updated_at
          ? `(updated ${Math.round((Date.now() - new Date(loc.updated_at)) / 60000)} minutes ago)`
          : '';
        return `Owner is ${placeStr} ${ago}`.trim();
      }

      case 'add_task': {
        await db.addTask(input.text, input.due_at || null);
        return `Task added: "${input.text}"`;
      }

      case 'get_tasks': {
        const tasks = await db.getTasks();
        if (tasks.length === 0) return 'No open tasks.';
        return tasks.map((t, i) =>
          `${i + 1}. [${t.id.slice(0, 6)}] ${t.text}${t.due_at ? ' — due ' + new Date(t.due_at).toLocaleDateString('en-IL') : ''}`
        ).join('\n');
      }

      case 'complete_task': {
        await db.completeTask(input.task_id);
        return `Task ${input.task_id} marked as complete.`;
      }

      case 'save_note': {
        await db.addNote(input.text, input.tag || 'general');
        return `Note saved: "${input.text}"`;
      }

      case 'get_notes': {
        const notes = await db.getNotes(input.tag || null);
        if (notes.length === 0) return 'No notes found.';
        return notes.map(n =>
          `[${n.tag}] ${n.text} (${new Date(n.created_at).toLocaleDateString('en-IL')})`
        ).join('\n');
      }

      case 'log_expense': {
        await db.logExpense(input.amount, input.category, input.description || '');
        return `Logged ₪${input.amount} in ${input.category}`;
      }

      case 'get_expense_summary': {
        const days = input.days || 30;
        const expenses = await db.getExpenses(days);
        if (expenses.length === 0) return `No expenses logged in the last ${days} days.`;
        const byCategory = {};
        expenses.forEach(e => {
          byCategory[e.category] = (byCategory[e.category] || 0) + parseFloat(e.amount);
        });
        const total = Object.values(byCategory).reduce((a, b) => a + b, 0);
        const lines = Object.entries(byCategory)
          .sort((a, b) => b[1] - a[1])
          .map(([cat, amt]) => `• ${cat}: ₪${amt.toFixed(0)}`);
        lines.push(`Total: ₪${total.toFixed(0)}`);
        return lines.join('\n');
      }

      case 'set_reminder': {
        await db.addReminder(input.text, input.trigger_type, input.trigger_time || null, input.trigger_place || null);
        const detail = input.trigger_type === 'time'
          ? `at ${input.trigger_time}`
          : `when arriving at ${input.trigger_place}`;
        return `Reminder set: "${input.text}" ${detail}`;
      }

      case 'send_family_message': {
        if (input.to && input.to !== 'owner') {
          await sendToNumber(input.to, input.message);
        } else {
          await sendToOwner(input.message);
        }
        return `Message sent.`;
      }

      default:
        return `Unknown tool: ${name}`;
    }
  } catch (err) {
    console.error(`Tool ${name} error:`, err);
    return `Error executing ${name}: ${err.message}`;
  }
}

module.exports = { TOOL_DEFINITIONS, executeTool };