export const VIBES = ['friendly', 'funny', 'playful', 'calm', 'sassy', 'thoughtful', 'dramatic', 'curious'] as const;
export type Vibe = typeof VIBES[number];
export type Message = { id: string; role: 'user' | 'assistant'; text: string; createdAt: number };
export type Conversation = { id: string; title: string; messages: Message[]; updatedAt: number };
export type State = {
  version: 1;
  onboarded: boolean;
  name: string;
  vibes: Vibe[];
  conversations: Conversation[];
  activeId: string | null;
  rememberChats: boolean;
};
export function initialState(): State {
  return { version: 1, onboarded: false, name: '', vibes: ['friendly', 'thoughtful'], conversations: [], activeId: null, rememberChats: true };
}
export function id() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`; }
export function createConversation(): Conversation {
  return { id: id(), title: 'a fresh start', messages: [], updatedAt: Date.now() };
}
export function appendMessage(state: State, conversationId: string, message: Message): State {
  return { ...state, conversations: state.conversations.map(c => c.id === conversationId ? {
    ...c, messages: [...c.messages, message], updatedAt: message.createdAt,
    title: c.messages.length === 0 && message.role === 'user' ? message.text.slice(0, 64) : c.title,
  } : c) };
}
// Reject incompatible or malformed persisted data instead of rendering a broken session.
export function restoreState(raw: string | null): State {
  if (!raw) return initialState();
  const s = JSON.parse(raw);
  if (s?.version !== 1 || typeof s.name !== 'string' || typeof s.onboarded !== 'boolean' ||
      typeof s.rememberChats !== 'boolean' || !Array.isArray(s.vibes) ||
      !s.vibes.every((v: unknown) => VIBES.includes(v as Vibe)) || !Array.isArray(s.conversations)) throw new Error('Saved data is not compatible.');
  const seen = new Set<string>();
  for (const c of s.conversations) {
    if (!c || typeof c.id !== 'string' || seen.has(c.id) || typeof c.title !== 'string' ||
        !Number.isFinite(c.updatedAt) || !Array.isArray(c.messages) || !c.messages.every((m: Message) =>
          m && typeof m.id === 'string' && ['user', 'assistant'].includes(m.role) && typeof m.text === 'string' && Number.isFinite(m.createdAt))) throw new Error('Saved conversations could not be read.');
    seen.add(c.id);
  }
  return { ...s, activeId: seen.has(s.activeId) ? s.activeId : null };
}
export function persistedState(state: State): string {
  return JSON.stringify(state.rememberChats ? state : { ...state, activeId: null, conversations: [] });
}
// Scripted, offline prototype responses. This is deliberately not presented as a live AI model.
export function demoReply(text: string, vibes: Vibe[], previousUserMessages = 0): string {
  const q = text.toLowerCase();
  if (/\b(suicid\w*|kill myself|hurt myself|end my life)\b/.test(q)) return "I'm sorry you're in so much pain. If you might act on these thoughts, contact local emergency services or go to the nearest emergency department now. Can you reach someone you trust to stay with you and move away from anything you could use to hurt yourself?";
  if (/\b(happy|excited|proud|good news|celebrate)\b/.test(q)) return "That sounds like something worth celebrating. What happened? I'd like to hear the part that made you smile.";
  if (/\b(stress\w*|overwhelm\w*|anxious|worr\w*)\b/.test(q)) return "It sounds like there's a lot on your mind. We can take it one piece at a time. What's taking up the most space right now?";
  if (/\b(alone|lonely|lost)\b/.test(q)) return "That sounds hard. Would it help to talk about when that feeling shows up, or think of one person you might reach out to?";
  if (/\b(work|study|exam|deadline|plan)\b/.test(q)) return "Let's make a little room to think. What's one thing you'd like to get done, and what's making it difficult to start?";
  if (/\b(joke|laugh|funny)\b/.test(q)) return "A tiny distraction: why did the notebook take a day off? Too many pressing issues. Want another, or shall we talk about your day?";
  if (/\b(hello|hi|hey)\b/.test(q)) return "Hey, good to see you. How has your day been, really?";
  if (previousUserMessages > 0) return "Tell me a little more about that. Would you prefer to talk it through, explore a small next step, or take a lighter turn?";
  return vibes.includes('playful') || vibes.includes('funny')
    ? "Okay, let's untangle that thought together. Where should we start: the big feeling or the little details?"
    : "You can take your time. What would you most like to share about that?";
}
