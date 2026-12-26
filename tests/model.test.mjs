import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendMessage, createConversation, demoReply, initialState, persistedState, restoreState } from '../src/model.ts';

test('a message updates only its conversation and derives its title', () => {
  const first = createConversation();
  const second = { ...createConversation(), id: 'other' };
  const before = { ...initialState(), conversations: [first, second] };
  const message = { id: 'message', role: 'user', text: 'A thought about tomorrow', createdAt: 42 };
  const after = appendMessage(before, first.id, message);
  assert.equal(after.conversations[0].title, message.text);
  assert.equal(after.conversations[0].updatedAt, 42);
  assert.deepEqual(after.conversations[0].messages, [message]);
  assert.strictEqual(after.conversations[1], second);
  assert.equal(before.conversations[0].messages.length, 0);
});

test('a late reply cannot recreate a deleted conversation', () => {
  const state = initialState();
  const after = appendMessage(state, 'deleted', { id: 'late', role: 'assistant', text: 'hello', createdAt: 4 });
  assert.deepEqual(after.conversations, []);
});

test('disabling history persistence strips all messages and active selection', () => {
  const conversation = createConversation();
  const state = { ...initialState(), name: 'Alex', rememberChats: false, activeId: conversation.id, conversations: [conversation] };
  const restored = restoreState(persistedState(state));
  assert.deepEqual(restored.conversations, []);
  assert.equal(restored.activeId, null);
  assert.equal(restored.name, 'Alex');
  assert.equal(state.conversations.length, 1);
});

test('saved conversations survive a complete state round trip', () => {
  const conversation = createConversation();
  const state = appendMessage({ ...initialState(), name: 'Alex', onboarded: true, activeId: conversation.id, conversations: [conversation] }, conversation.id, { id: '1', text: 'hello', role: 'user', createdAt: 1 });
  assert.deepEqual(restoreState(persistedState(state)), state);
});

test('stale active selection is cleared without losing conversations', () => {
  const state = { ...initialState(), activeId: 'missing', conversations: [createConversation()] };
  const restored = restoreState(JSON.stringify(state));
  assert.equal(restored.activeId, null);
  assert.equal(restored.conversations.length, 1);
});

test('malformed, unknown-version, invalid-vibe and duplicate-id data fail closed', () => {
  const c = createConversation();
  for (const raw of ['broken json', '{}', 'null', JSON.stringify({ ...initialState(), version: 2 }), JSON.stringify({ ...initialState(), vibes: ['unknown'] }), JSON.stringify({ ...initialState(), conversations: [c,c] }), JSON.stringify({ ...initialState(), conversations: [{ ...c, messages: [{ role: 'wrong' }] }] })]) {
    assert.throws(() => restoreState(raw));
  }
  assert.deepEqual(restoreState(null), initialState());
});

test('contextual demo replies respond to stress, celebration and continuing chats', () => {
  assert.match(demoReply('I am overwhelmed', ['calm']), /one piece at a time/);
  assert.match(demoReply('I have good news', ['friendly']), /celebrating/);
  assert.match(demoReply('something else happened', ['friendly'], 1), /Tell me a little more/);
});

test('high-risk language bypasses playful responses and gives immediate support', () => {
  const reply = demoReply('I want to hurt myself', ['funny', 'sassy']);
  assert.match(reply, /emergency/);
  assert.match(reply, /someone you trust/);
  assert.doesNotMatch(reply, /joke|pressing issues/);
});
