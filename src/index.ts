import { App } from '@slack/bolt';
import * as dotenv from 'dotenv';

dotenv.config();

const app = new App({
  token: process.env.SLACK_BOT_TOKEN as string,
  signingSecret: process.env.SLACK_SIGNING_SECRET as string,
  appToken: process.env.SLACK_APP_TOKEN as string,
  socketMode: true,
  logLevel: 'debug' as any, // Temporary to see initialization details
});

import { getEmbedding, generateAnswer, summarizeResolution, generateThreadReply } from './ai/gemini.js';
import { vectorStore } from './db/vectorStore.js';

let botUserId: string;

// Catch all events to see what Slack is sending
app.event(/^(.*)$/, async ({ event }) => {
  if (event.type !== 'message' && event.type !== 'app_mention') {
    console.log(`[EVENT] Received event for ${event.type}`);
  }
});

// Listen for any message in the designated channel
app.message(async ({ message, say, client }) => {
  // We only care about normal user messages, ignore bot messages or subtypes (like channel joins)
  if (message.subtype !== undefined) return;
  const msg = message as any; // Cast to access general message properties
  if (msg.bot_id) return;
  
  const channelId = msg.channel;
  if (channelId !== process.env.ENV_PROD_CHANNEL_ID) return;

  const text = msg.text?.trim();
  if (!text) return;

  try {
    const threadTs = msg.thread_ts;

    // Case 1: Brand new top-level issue posted
    if (!threadTs) {
      // Don't auto-say "searching." just quietly search and reply in thread
      
      const embedding = await getEmbedding(text);
      const topResults = await vectorStore.search(embedding, 2);

      if (topResults.length === 0) {
        await client.chat.postMessage({
          channel: channelId,
          thread_ts: msg.ts,
          text: "I couldn't find any similar past incidents in my database for this issue."
        });
        return;
      }

      const context = topResults.map((inc, i) => 
        `${i+1}. Issue: ${inc.issue}\n   Fix: ${inc.fix}${inc.link ? `\n   Ref: ${inc.link}` : ''}`
      ).join('\n\n');

      const answer = await generateAnswer(text, context);

      // Reply in a thread to the original message
      await client.chat.postMessage({
        channel: channelId,
        thread_ts: msg.ts, // This creates the thread!
        text: answer,
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*Based on past incidents, here is a suggested fix:*\n\n${answer}`
            }
          },
          {
            type: "divider"
          },
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: "*Related Archive Links:* " + topResults.map(r => `<${r.link}|${r.issue.substring(0, 30)}...>`).join(' | ')
            }
          }
        ]
      });

    } 
    // Case 2: A reply within an existing thread - we should hold a conversation!
    else {
      // First, let's establish context by fetching the whole thread
      const repliesRes = await client.conversations.replies({
        channel: channelId,
        ts: threadTs,
        limit: 20
      });

      if (!repliesRes.messages) return;

      // Ensure the bot has participated in this thread and didn't just ignore it
      // Or if the user mentioned the bot
      const botWasInvolved = repliesRes.messages.some(m => m.bot_id || m.user === botUserId);
      const userMentionedBot = text.includes(`<@${botUserId}>`); 
      
      // If the bot hasn't replied to the top level message, we don't intrude on a human conversation
      if (!botWasInvolved && !userMentionedBot) return;

      // Format thread history for Gemini
      const threadHistory = repliesRes.messages
        .filter(m => m.ts !== msg.ts) // EXCLUDE the very latest message because that's our `userQuery`
        .map(m => `${m.bot_id ? 'AI Support Bot' : 'Human User'}: ${m.text}`)
        .join('\n\n');

      // Generate a thread-aware reply
      const reply = await generateThreadReply(threadHistory, text);

      // Post the reply!
      await client.chat.postMessage({
        channel: channelId,
        thread_ts: threadTs,
        text: reply
      });
    }

  } catch (error) {
    console.error("Error processing message:", error);
    await client.chat.postMessage({
      channel: channelId,
      thread_ts: msg.thread_ts || msg.ts,
      text: "⚠️ Sorry, I encountered an error while analyzing the issue."
    }).catch(console.error); // Fallback error handling
  }
});

app.message('ping', async ({ message, say }) => {
  if (message.subtype === undefined || (message as any).subtype === 'bot_message') {
    await say(`Pong! <@${(message as any).user}>`);
  }
});

// Continuous Learning Loop: Listen for the ✅ reaction (white_check_mark)
app.event('reaction_added', async ({ event, client }) => {
  console.log(`[REACTION] Reaction added: ${event.reaction} to ${event.item.type} in channel ${event.item.channel}`);

  // Only process the reaction we care about
  if (event.reaction !== 'white_check_mark') {
    console.log(`[REACTION] Ignored reaction: ${event.reaction}`);
    return;
  }
  // Ensure it's in the correct channel
  if (event.item.channel !== process.env.ENV_PROD_CHANNEL_ID) {
    console.log(`[REACTION] Mismatch channel. Event channel: ${event.item.channel}, Expected: ${process.env.ENV_PROD_CHANNEL_ID}`);
    return;
  }
  // Ensure we're adding it to a message
  if (event.item.type !== 'message') {
    console.log(`[REACTION] Item type is not message: ${event.item.type}`);
    return;
  }

  console.log(`[REACTION] Processing ✅ resolution for message ${event.item.ts}...`);

  const channelId = event.item.channel;
  const messageTs = event.item.ts;

  try {
    // 1. Fetch the entire thread or message history
    const repliesRes = await client.conversations.replies({
      channel: channelId,
      ts: messageTs,
      limit: 50 // Fetch up to 50 messages in the thread
    });

    if (!repliesRes.messages || repliesRes.messages.length === 0) return;

    // 2. Format the thread into a clean text discussion
    // Prefix each message with "User X: message"
    const threadTexts = repliesRes.messages.map(msg => `User ${msg.user || 'Unknown'}: ${msg.text}`);

    // If there's only 1 message, there isn't really a "resolution" yet, but we'll try to let the AI decide
    if (threadTexts.length === 1) {
       console.log("Only 1 message in thread, might not be fully resolved.");
    }

    // 3. Summarize using Gemini
    const summary = await summarizeResolution(threadTexts);
    
    // If Gemini determined there's no clear issue or fix, ignore
    if (!summary || !summary.issue || !summary.fix) {
      console.log("Gemini could not extract a clear issue and fix from this thread.");
      return;
    }

    // 4. Ingest into Vector DB
    const linkRes = await client.chat.getPermalink({
      channel: channelId,
      message_ts: messageTs
    });
    
    const embedding = await getEmbedding(summary.issue);
    
    await vectorStore.save({
      issue: summary.issue,
      fix: summary.fix,
      embedding: embedding,
      link: linkRes.permalink || ''
    });

    // 5. Notify the channel that we learned it!
    await client.chat.postMessage({
      channel: channelId,
      thread_ts: messageTs, // Reply in thread to avoid spamming the main channel
      text: `✅ *Thanks! I have learned from this resolved issue.*\n\n*Issue:* ${summary.issue}\n*Fix:* ${summary.fix}\n\nI will suggest this fix if a similar issue happens in the future.`
    });

  } catch (error) {
    console.error("Error processing reaction_added:", error);
  }
});

(async () => {
  await vectorStore.init();
  const auth = await app.client.auth.test();
  botUserId = auth.user_id as string;
  console.log(`Bot initialized with User ID: ${botUserId}`);
  
  await app.start(Number(process.env.PORT) || 3000);
  console.log('⚡️ Slack app is running!');
})();
