/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { convexTest } from 'convex-test';
import agentTest from '@convex-dev/agent/test';
import schema from '../convex/schema';
import { api, internal } from '../convex/_generated/api';

const modules = import.meta.glob('../convex/**/*.ts');
const preferences = { name: 'Alice', vibes: ['friendly'], rememberChats: true, pushNotifications: false, newMessages: false, checkIns: false };
function setup() {
  const t = convexTest(schema, modules);
  agentTest.register(t);
  return { t, alice: t.withIdentity({ subject: 'alice', tokenIdentifier: 'clerk|alice' }), bob: t.withIdentity({ subject: 'bob', tokenIdentifier: 'clerk|bob' }) };
}
describe('OpenRouter replies', () => {
  const paginationOpts = { numItems: 30, cursor: null };
  const prompt = { text: 'Bite?', requestId: 'test-message-1', requestReply: true };
  const completed = (content: string) => Response.json({
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
  });
  const provider = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('OPENROUTER_API_KEY', 'unit-test-only');
    vi.stubEnv('OPENROUTER_MODEL', '');
    provider.mockReset().mockImplementation(async () => completed('Ni byiza!'));
    vi.stubGlobal('fetch', provider);
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  async function processNow(t: ReturnType<typeof setup>['t']) {
    vi.advanceTimersByTime(0);
    await t.finishInProgressScheduledFunctions();
  }
  test('the real scheduler saves one answer, carries context forward and skips storage-only and unrelated history', async () => {
    const { t, alice } = setup();
    await alice.mutation(api.profiles.save, { ...preferences, vibes: ['calm', 'curious'] });
    await alice.mutation(api.chat.send, { text: 'other thread', requestId: 'another-chat' });
    const { threadId } = await alice.mutation(api.chat.send, { text: 'private note', requestId: 'saved-only' });
    const first = await alice.mutation(api.chat.send, { ...prompt, threadId });
    expect(await alice.mutation(api.chat.send, { ...prompt, threadId })).toEqual(first);
    await processNow(t);
    expect(provider).toHaveBeenCalledTimes(1);
    const [url, options] = provider.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(String(options?.body));
    expect(body.model).toBe('openai/gpt-4.1-mini');
    expect(body.provider).toEqual({ data_collection: 'deny', zdr: true });
    expect(body.messages[0].content).toContain('calm, curious');
    expect(body.messages.slice(1)).toEqual([{ role: 'user', content: 'Bite?' }]);
    expect(String(options?.body)).not.toMatch(/private note|other thread|Alice|clerk\|alice|unit-test-only/);
    expect((await alice.query(api.chat.replyStatus, { threadId })).reply).toBeNull();
    await alice.mutation(api.chat.send, { ...prompt, text: 'and you?', requestId: 'test-message-2', threadId });
    await processNow(t);
    expect(JSON.parse(String(provider.mock.calls[1][1]?.body)).messages.slice(1)).toEqual([
      { role: 'user', content: 'Bite?' }, { role: 'assistant', content: 'Ni byiza!' }, { role: 'user', content: 'and you?' },
    ]);
    const rows = (await alice.query(api.chat.messages, { threadId, paginationOpts })).page;
    expect(rows.map(m => m.role)).toEqual(['assistant','user','assistant','user','user']);
  });
  test('no credentials means no provider requests or scripted cloud responses', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const { t, alice } = setup();
    expect(await alice.query(api.chat.replyStatus, {})).toEqual({ enabled: false, reply: null });
    const { threadId } = await alice.mutation(api.chat.send, { ...prompt, requestReply: false });
    await processNow(t);
    expect(provider).not.toHaveBeenCalled();
    expect((await alice.query(api.chat.messages, { threadId, paginationOpts })).page).toHaveLength(1);
  });
  test('only the owner can retry a failed answer, without resending the prompt or accepting a stale result', async () => {
    const { t, alice, bob } = setup();
    provider.mockResolvedValueOnce(new Response('sensitive provider details', { status: 429 }));
    const sent = await alice.mutation(api.chat.send, prompt);
    await processNow(t);
    const args = { ...sent, attempt: 1 };
    const result = await alice.query(api.chat.replyStatus, { threadId: sent.threadId });
    expect(result.reply).toEqual({ messageId: sent.messageId, attempt: 1, status: 'limited' });
    await expect(bob.query(api.chat.replyStatus, { threadId: sent.threadId })).rejects.toThrow(/unavailable/);
    await expect(bob.mutation(api.chat.retryReply, args)).rejects.toThrow(/unavailable/);
    await alice.mutation(api.chat.retryReply, args);
    await alice.mutation(api.chat.retryReply, args);
    await t.mutation(internal.chat.finishReply, { ...args, text: 'late' });
    await processNow(t);
    expect(provider).toHaveBeenCalledTimes(2);
    const rows = (await alice.query(api.chat.messages, { threadId: sent.threadId, paginationOpts })).page;
    expect(rows.map(m => m.text)).toEqual(['Ni byiza!', 'Bite?']);
  });
  test('deleting a queued conversation stops dispatch and ignores late completions', async () => {
    const { t, alice } = setup();
    const sent = await alice.mutation(api.chat.send, prompt);
    await alice.mutation(api.chat.remove, { threadId: sent.threadId });
    await processNow(t);
    await t.mutation(internal.chat.finishReply, { ...sent, attempt: 1, text: 'late' });
    expect(provider).not.toHaveBeenCalled();
    expect((await alice.query(api.chat.list, { paginationOpts })).page).toEqual([]);
  });
  test('a timeout, a rejected completion or an incomplete response never becomes a chat message', async () => {
    const { t, alice } = setup();
    provider.mockRejectedValueOnce(new DOMException('private details', 'TimeoutError'))
      .mockResolvedValueOnce(Response.json({ error: { message: 'private details' } }))
      .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'length', message: { role: 'assistant', content: 'unfinished' } }] }));
    const sent = await alice.mutation(api.chat.send, prompt);
    for (let i = 1; i <= 3; i++) {
      await processNow(t);
      const state = await alice.query(api.chat.replyStatus, { threadId: sent.threadId });
      expect(state.reply).toEqual({ messageId: sent.messageId, status: 'failed', attempt: i });
      if (i < 3) await alice.mutation(api.chat.retryReply, { ...sent, attempt: i });
    }
    expect((await alice.query(api.chat.messages, { threadId: sent.threadId, paginationOpts })).page.map(m => m.text)).toEqual(['Bite?']);
  });
  test('the rate limit is per account across conversations, and the context is bounded', async () => {
    vi.stubEnv('OPENROUTER_MODEL', 'alternative/example');
    const { t, alice, bob } = setup();
    const sent = await alice.mutation(api.chat.send, { ...prompt, text: 'a'.repeat(4000) });
    await processNow(t);
    for (let i = 2; i <= 8; i++) {
      await alice.mutation(api.chat.send, { ...prompt, threadId: sent.threadId, requestId: 'test-message-' + i, text: 'b'.repeat(4000) });
      await processNow(t);
    }
    const last = JSON.parse(String(provider.mock.calls[7][1]?.body));
    expect(last.model).toBe('alternative/example');
    expect(last.messages.length).toBeLessThanOrEqual(13);
    expect(last.messages.slice(1).map((m: {content:string}) => m.content).join('').length).toBeLessThanOrEqual(12000);
    const limited = await alice.mutation(api.chat.send, { ...prompt, requestId: 'test-message-9' });
    expect((await alice.query(api.chat.replyStatus, { threadId: limited.threadId })).reply?.status).toBe('limited');
    await bob.mutation(api.chat.send, prompt);
    await processNow(t);
    expect(provider).toHaveBeenCalledTimes(9);
    vi.advanceTimersByTime(61000);
    await alice.mutation(api.chat.retryReply, { ...limited, attempt: 1 });
    await processNow(t);
    expect(provider).toHaveBeenCalledTimes(10);
  });
  test('a stalled job expires and cannot save a reply after the next turn', async () => {
    const { t, alice } = setup();
    const sent = await alice.mutation(api.chat.send, prompt);
    await t.mutation(internal.chat.claimReply, { ...sent, attempt: 1 });
    await expect(alice.mutation(api.chat.send, { ...prompt, threadId: sent.threadId, requestId: 'next-prompt' })).rejects.toThrow(/wait/);
    await processNow(t);
    expect(provider).not.toHaveBeenCalled();
    vi.advanceTimersByTime(91000);
    await t.finishInProgressScheduledFunctions();
    expect((await alice.query(api.chat.replyStatus, { threadId: sent.threadId })).reply?.status).toBe('failed');
    await alice.mutation(api.chat.send, { ...prompt, text: 'next', threadId: sent.threadId, requestId: 'next-prompt' });
    await t.mutation(internal.chat.finishReply, { ...sent, attempt: 1, text: 'stale' });
    await processNow(t);
    const rows = (await alice.query(api.chat.messages, { threadId: sent.threadId, paginationOpts })).page;
    expect(rows.map(m => m.text)).toEqual(['Ni byiza!', 'next', 'Bite?']);
  });
});
describe('account isolation', () => {
  test('anonymous clients cannot send messages or save preferences', async () => {
    const { t } = setup();
    await expect(t.mutation(api.chat.send, { text:'hello',requestId:'request-0001' })).rejects.toThrow(/Sign in/);
    await expect(t.mutation(api.profiles.save, preferences)).rejects.toThrow(/Sign in/);
    await expect(t.action(api.media.requestUpload,{kind:'avatar',contentType:'image/png',size:100})).rejects.toThrow(/Sign in/);
  });
  test('profiles are read and updated only for the authenticated account', async () => {
    const { alice, bob } = setup();
    await alice.mutation(api.profiles.save, preferences);
    expect((await alice.query(api.profiles.me,{}))?.name).toBe('Alice');
    expect(await bob.query(api.profiles.me,{})).toBeNull();
    await bob.mutation(api.profiles.save, { ...preferences,name:'Bob' });
    expect((await alice.query(api.profiles.me,{}))?.name).toBe('Alice');
  });
  test('another account cannot list, read, append to or delete a conversation', async () => {
    const { alice, bob } = setup();
    const sent = await alice.mutation(api.chat.send,{ text:'A private thought',requestId:'request-0002' });
    expect((await bob.query(api.chat.list,{paginationOpts:{numItems:10,cursor:null}})).page).toEqual([]);
    await expect(bob.query(api.chat.messages,{threadId:sent.threadId,paginationOpts:{numItems:10,cursor:null}})).rejects.toThrow(/unavailable/);
    await expect(bob.mutation(api.chat.send,{threadId:sent.threadId,text:'intrusion',requestId:'request-0003'})).rejects.toThrow(/unavailable/);
    await expect(bob.mutation(api.chat.remove,{threadId:sent.threadId})).rejects.toThrow(/unavailable/);
    expect((await alice.query(api.chat.messages,{threadId:sent.threadId,paginationOpts:{numItems:10,cursor:null}})).page).toHaveLength(1);
  });
  test('retries with the same request ID do not duplicate a thread or message', async () => {
    const { alice } = setup();
    const args = { text:'Save this once',requestId:'request-0004' };
    const first = await alice.mutation(api.chat.send,args);
    expect(await alice.mutation(api.chat.send,args)).toEqual(first);
    expect((await alice.query(api.chat.list,{paginationOpts:{numItems:10,cursor:null}})).page).toHaveLength(1);
    expect((await alice.query(api.chat.messages,{threadId:first.threadId,paginationOpts:{numItems:10,cursor:null}})).page).toHaveLength(1);
  });
  test('deleted conversations cannot be recreated by replaying an old request', async () => {
    const { alice } = setup();
    const args = { text:'This should be deletable',requestId:'request-0005' };
    const sent = await alice.mutation(api.chat.send,args);
    await alice.mutation(api.chat.remove,{threadId:sent.threadId});
    await expect(alice.mutation(api.chat.send,args)).rejects.toThrow(/deleted/);
    expect((await alice.query(api.chat.list,{paginationOpts:{numItems:10,cursor:null}})).page).toHaveLength(0);
  });
  test('a stolen media ID does not authorize a download or deletion', async () => {
    const { t, bob } = setup();
    const id = await t.run(ctx => ctx.db.insert('media',{owner:'clerk|alice',key:'alice/avatar/test',kind:'avatar',contentType:'image/png',size:100,status:'ready',expiresAt:Date.now()+60000,createdAt:Date.now()}));
    await expect(bob.action(api.media.readUrl,{id})).rejects.toThrow(/unavailable/);
    await bob.action(api.media.cancelUpload,{id});
    expect(await t.run(ctx => ctx.db.get(id))).not.toBeNull();
  });
  test('unsupported media and invalid messages fail before storage writes', async () => {
    const { t, alice } = setup();
    await expect(alice.action(api.media.requestUpload,{kind:'avatar',contentType:'text/html',size:100})).rejects.toThrow(/not supported/);
    await expect(alice.mutation(api.chat.send,{text:'x'.repeat(4001),requestId:'request-0006'})).rejects.toThrow(/invalid/);
    expect(await t.run(ctx => ctx.db.query('threads').take(1))).toHaveLength(0);
    expect(await t.run(ctx => ctx.db.query('media').take(1))).toHaveLength(0);
  });
});
