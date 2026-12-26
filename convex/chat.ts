import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { createThread, listMessages, saveMessage } from '@convex-dev/agent';
import { internalMutation, query, mutation, type MutationCtx } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { internal } from './_generated/api';
import { replyState } from './schema';
import { componentRefs } from './componentRefs';

const replyArgs = { threadId: v.id('threads'), messageId: v.string(), attempt: v.number() };
const hasKey = () => !!process.env.OPENROUTER_API_KEY?.trim();

export const replyStatus = query({
  args: { threadId: v.optional(v.id('threads')) },
  returns: v.object({ enabled: v.boolean(), reply: v.union(replyState, v.null()) }),
  handler: async (ctx, { threadId }) => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to check replies.');
    const thread = threadId && await ctx.db.get(threadId);
    if (threadId && (!thread || thread.owner !== user.tokenIdentifier)) throw new Error('Conversation unavailable.');
    return { enabled: hasKey(), reply: thread?.reply ?? null };
  },
});

async function queueReply(ctx: MutationCtx, thread: Doc<'threads'>, messageId: string, attempt: number) {
  const args = { threadId: thread._id, messageId, attempt };
  const row = await ctx.db.query('replyLimits').withIndex('by_owner', q => q.eq('owner', thread.owner)).unique();
  const now = Date.now();
  const attempts = (row?.attempts ?? []).filter(time => time > now - 60000);
  if (!hasKey() || attempts.length >= 8) {
    await ctx.db.patch(thread._id, { reply: { messageId, attempt, status: hasKey() ? 'limited' : 'failed' } });
    return;
  }
  attempts.push(now);
  if (row) await ctx.db.patch(row._id, { attempts });
  else await ctx.db.insert('replyLimits', { owner: thread.owner, attempts });
  await ctx.db.patch(thread._id, { reply: { messageId, attempt, status: 'queued' } });
  await ctx.scheduler.runAfter(0, internal.openrouter.generate, args);
  // A crashed action must never leave the composer permanently locked.
  await ctx.scheduler.runAfter(90000, internal.chat.finishReply, args);
}

const threadView = v.object({ id: v.id('threads'), title: v.string(), updatedAt: v.number() });
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(threadView), continueCursor: v.string(), isDone: v.boolean() }),
  handler: async (ctx, { paginationOpts }) => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to read conversations.');
    const rows = await ctx.db.query('threads').withIndex('by_owner_and_updatedAt', q => q.eq('owner', user.tokenIdentifier)).order('desc').paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 30) });
    return { page: rows.page.map(t => ({ id: t._id, title: t.title, updatedAt: t.updatedAt })), continueCursor: rows.continueCursor, isDone: rows.isDone };
  },
});
export const messages = query({
  args: { threadId: v.id('threads'), paginationOpts: paginationOptsValidator },
  returns: v.object({ page: v.array(v.object({ id: v.string(), role: v.union(v.literal('user'), v.literal('assistant')), text: v.string(), createdAt: v.number() })), continueCursor: v.string(), isDone: v.boolean() }),
  handler: async (ctx, { threadId, paginationOpts }) => {
    const user = await ctx.auth.getUserIdentity();
    const thread = await ctx.db.get(threadId);
    if (!user || !thread || thread.owner !== user.tokenIdentifier) throw new Error('Conversation unavailable.');
    const result = await listMessages(ctx, componentRefs.agent, { threadId: thread.agentThreadId, paginationOpts: { ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 50) }, excludeToolMessages: true });
    return { page: result.page.flatMap(m => {
      const role = m.message?.role;
      if (role !== 'user' && role !== 'assistant') return [];
      const content = m.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content) ? content.flatMap(p => p.type === 'text' ? [p.text] : []).join('\n') : '';
      return [{ id: m._id, role, text, createdAt: m._creationTime }];
    }), continueCursor: result.continueCursor, isDone: result.isDone };
  },
});
export const send = mutation({
  args: { threadId: v.optional(v.id('threads')), text: v.string(), requestId: v.string(), requestReply: v.optional(v.boolean()) },
  returns: v.object({ threadId: v.id('threads'), messageId: v.string() }),
  handler: async (ctx, args) => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error('Sign in to send a message.');
    const text = args.text.trim();
    if (!text || text.length > 4000 || args.requestId.length < 8 || args.requestId.length > 100) throw new Error('Message is invalid.');
    const old = await ctx.db.query('messageRequests').withIndex('by_owner_and_requestId', q => q.eq('owner', user.tokenIdentifier).eq('requestId', args.requestId)).unique();
    if (old) {
      const thread = await ctx.db.get(old.threadId);
      if (!thread || thread.owner !== user.tokenIdentifier) throw new Error('The original conversation was deleted.');
      return { threadId: old.threadId, messageId: old.messageId };
    }
    let threadId = args.threadId;
    let thread = threadId ? await ctx.db.get(threadId) : null;
    if (threadId && (!thread || thread.owner !== user.tokenIdentifier)) throw new Error('Conversation unavailable.');
    if (!thread) {
      const agentThreadId = await createThread(ctx, componentRefs.agent, { userId: user.tokenIdentifier, title: text.slice(0, 64) });
      threadId = await ctx.db.insert('threads', { owner: user.tokenIdentifier, agentThreadId, title: text.slice(0, 64), updatedAt: Date.now() });
      thread = await ctx.db.get(threadId);
    }
    if (!thread || !threadId) throw new Error('Could not create conversation.');
    if (thread.reply?.status === 'queued' || thread.reply?.status === 'generating') {
      throw new Error('Please wait for the current reply.');
    }
    const result = await saveMessage(ctx, componentRefs.agent, { threadId: thread.agentThreadId, userId: user.tokenIdentifier, message: { role: 'user', content: text } });
    // Older clients and storage-only messages form a hard boundary for AI history.
    await ctx.db.patch(threadId, {
      updatedAt: Date.now(), reply: undefined,
      aiFirstOrder: args.requestReply ? thread.aiFirstOrder ?? result.message.order : undefined,
    });
    await ctx.db.insert('messageRequests', { owner: user.tokenIdentifier, requestId: args.requestId, threadId, messageId: result.messageId, createdAt: Date.now() });
    if (args.requestReply) await queueReply(ctx, thread, result.messageId, 1);
    return { threadId, messageId: result.messageId };
  },
});
function matches(thread: Doc<'threads'> | null, args: { messageId: string; attempt: number }) {
  return thread?.reply?.messageId === args.messageId && thread.reply.attempt === args.attempt;
}

export const retryReply = mutation({
  args: replyArgs, returns: v.null(),
  handler: async (ctx, args) => {
    const user = await ctx.auth.getUserIdentity();
    const thread = await ctx.db.get(args.threadId);
    if (!user || !thread || thread.owner !== user.tokenIdentifier) throw new Error('Conversation unavailable.');
    if (!matches(thread, args) || !['limited', 'failed'].includes(thread.reply!.status)) return null;
    await queueReply(ctx, thread, args.messageId, args.attempt + 1);
    return null;
  },
});

const turn = v.object({ role: v.union(v.literal('user'), v.literal('assistant')), content: v.string() });
export const claimReply = internalMutation({
  args: replyArgs,
  returns: v.union(v.null(), v.object({ history: v.array(turn), vibes: v.array(v.string()) })),
  handler: async (ctx, args) => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread || !matches(thread, args) || thread.reply?.status !== 'queued') return null;
    const profile = await ctx.db.query('profiles').withIndex('by_owner', q => q.eq('owner', thread.owner)).unique();
    const { page } = await listMessages(ctx, componentRefs.agent, {
      threadId: thread.agentThreadId, paginationOpts: { cursor: null, numItems: 12 }, excludeToolMessages: true,
    });
    if (thread.aiFirstOrder === undefined || page[0]?._id !== args.messageId || page[0].message?.role !== 'user') {
      await ctx.db.patch(thread._id, { reply: { ...thread.reply, status: 'failed' } });
      return null;
    }
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    let remaining = 12000;
    for (const row of page) {
      if (row.order < thread.aiFirstOrder) break;
      const message = row.message;
      if (message?.role !== 'assistant' && message?.role !== 'user') continue;
      const content = typeof message.content === 'string' ? message.content :
        message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n');
      if (content.length > remaining) break;
      if (!content.trim()) continue;
      history.push({ role: message.role, content });
      remaining -= content.length;
    }
    await ctx.db.patch(thread._id, { reply: { ...thread.reply, status: 'generating' } });
    return { history: history.reverse(), vibes: profile?.vibes ?? ['friendly', 'thoughtful'] };
  },
});

export const finishReply = internalMutation({
  args: { ...replyArgs, text: v.optional(v.string()), limited: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const thread = await ctx.db.get(args.threadId);
    if (!thread || !matches(thread, args) || !thread.reply) return null;
    if (thread.reply.status !== 'generating' && thread.reply.status !== 'queued') return null;
    const text = args.text?.trim();
    if (!text || text.length > 8000) {
      await ctx.db.patch(thread._id, { reply: { ...thread.reply, status: args.limited ? 'limited' : 'failed' } });
      return null;
    }
    if (thread.reply.status !== 'generating') return null;
    await saveMessage(ctx, componentRefs.agent, {
      threadId: thread.agentThreadId, userId: thread.owner, promptMessageId: args.messageId,
      message: { role: 'assistant', content: text },
    });
    await ctx.db.patch(thread._id, { updatedAt: Date.now(), reply: undefined });
    return null;
  },
});
export const remove = mutation({
  args: { threadId: v.id('threads') }, returns: v.null(),
  handler: async (ctx, { threadId }) => {
    const user = await ctx.auth.getUserIdentity();
    const thread = await ctx.db.get(threadId);
    if (!user || !thread || thread.owner !== user.tokenIdentifier) throw new Error('Conversation unavailable.');
    await ctx.runMutation(componentRefs.agent.threads.deleteAllForThreadIdAsync, { threadId: thread.agentThreadId, limit: 100 });
    await ctx.db.delete(threadId);
    return null;
  },
});
