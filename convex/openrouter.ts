'use node';

import { v } from 'convex/values';
import { internalAction } from './_generated/server';
import { internal } from './_generated/api';

const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
const defaultModel = 'openai/gpt-4.1-mini';

function companionPrompt(vibes: string[]) {
  return [
    'You are ZONO, an AI companion. Reply in the language the user is using, including Kinyarwanda, English or French.',
    'Use a ' + vibes.join(', ') + ' tone when appropriate. Be warm, specific and concise. Ask at most one natural follow-up question.',
    'Use plain text for a phone screen. Respond directly to what the user shared. Do not invent memories or claim to be human.',
    'Support human relationships and independence. Never encourage exclusivity or emotional dependence.',
    'Be calm and serious for distress regardless of style. You are not a clinician. Do not diagnose.',
    'For imminent danger or self-harm, encourage immediate real-world help from local emergency services and a trusted person nearby. Never invent hotline numbers.',
  ].join(' ');
}

export const generate = internalAction({
  args: { threadId: v.id('threads'), messageId: v.string(), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const input = await ctx.runMutation(internal.chat.claimReply, args);
    if (!input) return null;
    const key = process.env.OPENROUTER_API_KEY?.trim();
    let text: string | undefined;
    let limited = false;
    if (key && input.history.length) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(30000),
          redirect: 'error',
          body: JSON.stringify({
            model: process.env.OPENROUTER_MODEL?.trim() || defaultModel,
            messages: [{ role: 'system', content: companionPrompt(input.vibes) }, ...input.history],
            max_tokens: 400,
            provider: { data_collection: 'deny', zdr: true },
          }),
        });
        limited = response.status === 429;
        if (response.ok) {
          const result = await response.json();
          const choice = result?.choices?.[0];
          if (!result?.error && !choice?.error && choice?.finish_reason === 'stop' &&
              choice?.message?.role === 'assistant' && typeof choice.message.content === 'string') {
            text = choice.message.content;
          }
        }
      } catch {
        // Provider errors and headers can include private data. Persist only a retryable state.
      }
    }
    await ctx.runMutation(internal.chat.finishReply, { ...args, text, limited });
    return null;
  },
});
