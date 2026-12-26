import React, { Component, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ClerkProvider, useAuth, useClerk, useSession, useUser } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { ConvexReactClient, useConvexAuth, useMutation, usePaginatedQuery, useQuery } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import type { FunctionReturnType } from 'convex/server';
import type { Id } from '../convex/_generated/dataModel';
import { api } from '../convex/_generated/api';
import { AuthFlow } from './AuthFlow';
import { initialState, id, type State, type Vibe } from './model';
import { Mark } from './Mark';

type Preferences = { name: string; vibes: string[]; rememberChats: boolean; pushNotifications: boolean; newMessages: boolean; checkIns: boolean };
export type CloudController = {
  state: State; ready: boolean; error: string; profile: Preferences;
  ai: FunctionReturnType<typeof api.chat.replyStatus> | undefined;
  retryReply: () => Promise<void>;
  select: (threadId: string | null) => void;
  send: (text: string) => Promise<void>;
  save: (patch: Partial<Preferences>) => Promise<void>;
  remove: (threadId: string) => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
  olderMessages: (() => void) | null; moreThreads: (() => void) | null;
};
const clientUrl = process.env.EXPO_PUBLIC_CONVEX_URL;
const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
export const connectedMode = process.env.EXPO_PUBLIC_DEMO_MODE !== 'true' && !!clientUrl && !!publishableKey;
const convex = connectedMode ? new ConvexReactClient(clientUrl!) : null;

export function ConnectedRoot({ children }: { children: (controller: CloudController) => ReactNode }) {
  if (!convex || !publishableKey) return null;
  return <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache} __experimental_disableNativeClientSync><ConvexProviderWithClerk client={convex} useAuth={useAuth}><Gate>{children}</Gate></ConvexProviderWithClerk></ClerkProvider>;
}
function Gate({ children }: { children: (controller: CloudController) => ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const { session } = useSession();
  const backend = useConvexAuth();
  const { signOut } = useClerk();
  const [attempt, setAttempt] = useState(0);
  if (!isLoaded) return <Loading/>;
  if (!isSignedIn) return <AuthFlow/>;
  if (session?.currentTask) return <View style={s.center}><Mark/><Text style={s.copy}>Your account needs an additional verification step before you can continue.</Text><Pressable accessibilityRole="button" onPress={() => void signOut()} style={s.button}><Text>return to sign in</Text></Pressable></View>;
  if (!backend.isAuthenticated) return <View style={s.center}><Mark/><ActivityIndicator color="#fff"/><Text style={s.copy}>Connecting your account…</Text><Pressable accessibilityRole="button" onPress={() => void signOut()} style={s.button}><Text>sign out</Text></Pressable></View>;
  return <ConnectionBoundary key={attempt} retry={() => setAttempt(a => a + 1)} signOut={() => void signOut()}><CloudBridge>{children}</CloudBridge></ConnectionBoundary>;
}
function CloudBridge({ children }: { children: (controller: CloudController) => ReactNode }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const profile = useQuery(api.profiles.me, {});
  const threads = usePaginatedQuery(api.chat.list, {}, { initialNumItems: 30 });
  const [activeId, setActiveId] = useState<Id<'threads'> | null>(null);
  const ai = useQuery(api.chat.replyStatus, activeId ? { threadId: activeId } : {});
  const retry = useMutation(api.chat.retryReply);
  const messages = usePaginatedQuery(api.chat.messages, activeId ? { threadId: activeId } : 'skip', { initialNumItems: 50 });
  const save = useMutation(api.profiles.save);
  const send = useMutation(api.chat.send);
  const remove = useMutation(api.chat.remove);
  const [error, setError] = useState('');
  const request = useRef<{ text: string; threadId: Id<'threads'> | null; requestId: string; requestReply: boolean } | null>(null);
  const selectionRevision = useRef(0);
  const defaults: Preferences = { name: user?.firstName ?? '', vibes: ['friendly','thoughtful'], rememberChats: true, pushNotifications: false, newMessages: false, checkIns: false };
  const prefs: Preferences = profile ? {
    name: profile.name, vibes: profile.vibes, rememberChats: profile.rememberChats,
    pushNotifications: profile.pushNotifications, newMessages: profile.newMessages, checkIns: profile.checkIns,
  } : defaults;
  const state: State = {
    ...initialState(), onboarded: profile != null, name: prefs.name, vibes: prefs.vibes as Vibe[],
    activeId, rememberChats: prefs.rememberChats,
    conversations: threads.results.map(t => ({ id: t.id, title: t.title, updatedAt: t.updatedAt, messages: t.id === activeId ? [...messages.results].reverse() : [] })),
  };
  return children({
    state, ready: profile !== undefined && threads.status !== 'LoadingFirstPage', error, profile: prefs, ai,
    retryReply: async () => {
      if (!activeId || !ai?.enabled || !ai.reply) return;
      const revision = selectionRevision.current;
      setError('');
      try { await retry({ threadId: activeId, messageId: ai.reply.messageId, attempt: ai.reply.attempt }); }
      catch { if (selectionRevision.current === revision) setError('Could not request a new reply. Please try again.'); }
    },
    select: threadId => { selectionRevision.current++; request.current = null; setError(''); setActiveId(threadId as Id<'threads'> | null); },
    send: async text => {
      setError('');
      if (!ai) throw new Error('Chat is still loading.');
      if (!request.current || request.current.text !== text || request.current.threadId !== activeId || request.current.requestReply !== ai.enabled) {
        request.current = { text, threadId: activeId, requestId: id(), requestReply: ai.enabled };
      }
      const job = request.current;
      const revision = selectionRevision.current;
      try {
        const result = await send({ text, threadId: job.threadId ?? undefined, requestId: job.requestId, requestReply: job.requestReply });
        if (selectionRevision.current === revision) setActiveId(result.threadId);
        if (request.current === job) request.current = null;
      } catch (e) { if (selectionRevision.current === revision) setError('The message could not be saved. Try sending it again.'); throw e; }
    },
    save: async patch => { await save({ ...prefs, ...patch }); },
    remove: async threadId => { await remove({ threadId: threadId as Id<'threads'> }); if (threadId === activeId) setActiveId(null); },
    signOut: async () => { await signOut(); },
    clearError: () => setError(''),
    olderMessages: activeId && messages.status === 'CanLoadMore' ? () => messages.loadMore(50) : null,
    moreThreads: threads.status === 'CanLoadMore' ? () => threads.loadMore(30) : null,
  });
}
function Loading() { return <View style={s.center}><Mark/><ActivityIndicator color="#fff"/></View>; }
class ConnectionBoundary extends Component<{ children: ReactNode; retry: () => void; signOut: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <View style={s.center}><Mark/><Text style={s.title}>a moment to reconnect.</Text><Text style={s.copy}>Your account connection is not ready yet.{ '\n' }Try again shortly.</Text><Pressable accessibilityRole="button" onPress={this.props.retry} style={s.button}><Text>try again</Text></Pressable><Pressable accessibilityRole="button" onPress={this.props.signOut} style={s.button}><Text>sign out</Text></Pressable></View> : this.props.children;
  }
}
const s = StyleSheet.create({ center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', padding: 30, gap: 24 }, title: { fontFamily: 'Zono', fontSize: 26, color: '#fff' }, copy: { fontFamily: 'Zono', fontSize: 15, color: '#aaa', textAlign: 'center', lineHeight: 24 }, button: { backgroundColor: '#fff', borderRadius: 30, paddingHorizontal: 35, paddingVertical: 15 } });
