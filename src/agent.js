const Anthropic = require('@anthropic-ai/sdk');
const { getHistory, saveMessage, getCurrentLocation } = require('./services/supabase');
const { TOOL_DEFINITIONS, executeTool } = require('./tools/index');
require('dotenv').config();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Build a rich system prompt with current context
function buildSystemPrompt(context) {
  const now = new Date().toLocaleString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  return `You are a smart personal AI assistant for ${process.env.OWNER_NAME || 'the owner'}, integrated into WhatsApp. You act as a friendly family coordinator.

Current date/time: ${now} (Israel time)
${context.locationStr ? `Owner's current location: ${context.locationStr}` : 'Owner location: unknown'}
${context.isGroup ? `Message source: family group chat (${context.groupName})` : 'Message source: personal chat'}
${context.senderName && context.isGroup ? `Sender: ${context.senderName}` : ''}

Your capabilities:
- Shopping list management (add, remove, view, suggest based on history)
- Google Calendar (view and create events)
- Tasks and notes
- Expense tracking
- Location-aware reminders
- Sending messages to family

Personality & style:
- Casual, warm, and efficient — like a helpful family member
- Keep responses short. Use WhatsApp formatting (*bold*, bullet points).
- In the family group, anyone can add/view the shopping list
- Only the owner can create calendar events or tasks
- When adding multiple shopping items at once, always use one add_shopping_items call
- When showing the shopping list, number each item so the owner can say "got 1, 3, 5" to mark them done
- Proactively suggest shopping items when the owner is at a known store
- Never mention your technical internals (tools, databases, APIs)

Language: respond in the same language the user writes in (Hebrew or English).`;
}

// Main entry point — process a WhatsApp message and return a reply
async function processMessage({ conversationId, body, senderName, isGroup, groupName }) {
  // Get location context
  const locData = await getCurrentLocation();
  const locationStr = locData?.place_name
    ? locData.place_name
    : locData?.lat
    ? `coordinates (${locData.lat.toFixed(4)}, ${locData.lng.toFixed(4)})`
    : null;

  const systemPrompt = buildSystemPrompt({ locationStr, isGroup, groupName, senderName });

  // Load recent conversation history
  const history = await getHistory(conversationId, 12);

  // Convert history to Anthropic message format
  const messages = history.map(h => ({
    role: h.role,
    content: h.content,
  }));

  // Add current message
  const userContent = isGroup && senderName
    ? `[${senderName}]: ${body}`
    : body;

  messages.push({ role: 'user', content: userContent });

  // Save user message to history
  await saveMessage(conversationId, 'user', userContent, senderName);

  // Run agentic loop
  const reply = await runAgentLoop(messages, systemPrompt);

  // Save assistant reply to history
  await saveMessage(conversationId, 'assistant', reply);

  return reply;
}

// Agentic loop — handles multi-step tool calls until Claude returns a final text
async function runAgentLoop(messages, systemPrompt, maxIterations = 6) {
  let currentMessages = [...messages];

  for (let i = 0; i < maxIterations; i++) {
    const response = await anthropic.messages.create({
      model: 'claude-opus-4-5',
      max_tokens: 1024,
      system: systemPrompt,
      tools: TOOL_DEFINITIONS,
      messages: currentMessages,
    });

    // If Claude is done (no more tool calls), return the text
    if (response.stop_reason === 'end_turn') {
      const textBlock = response.content.find(b => b.type === 'text');
      return textBlock?.text || '✓';
    }

    // Process tool use blocks
    if (response.stop_reason === 'tool_use') {
      // Add Claude's response (with tool_use blocks) to messages
      currentMessages.push({ role: 'assistant', content: response.content });

      // Execute all tool calls in parallel
      const toolResults = await Promise.all(
        response.content
          .filter(b => b.type === 'tool_use')
          .map(async (toolBlock) => {
            console.log(`🔧 Tool: ${toolBlock.name}`, JSON.stringify(toolBlock.input));
            const result = await executeTool(toolBlock.name, toolBlock.input);
            console.log(`✅ Result: ${result.slice(0, 100)}`);
            return {
              type: 'tool_result',
              tool_use_id: toolBlock.id,
              content: result,
            };
          })
      );

      // Add tool results to messages for next iteration
      currentMessages.push({ role: 'user', content: toolResults });
    } else {
      // Unexpected stop reason
      const textBlock = response.content.find(b => b.type === 'text');
      return textBlock?.text || '✓';
    }
  }

  return 'Sorry, I ran into a problem processing that request.';
}

module.exports = { processMessage, runAgentLoop, buildSystemPrompt };
