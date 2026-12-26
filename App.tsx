import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Mark, Icon, type IconName } from './src/Mark';
import { VIBES, appendMessage, createConversation, demoReply, id, initialState, type State, type Vibe } from './src/model';
import { loadState, saveState } from './src/storage';
import { connectedMode, ConnectedRoot, type CloudController } from './src/CloudWorkspace';
import { AccountPanel, NotificationsPanel, SettingsPanel } from './src/AccountPanels';

type Screen = 'welcome' | 'profile' | 'vibes' | 'chat' | 'history' | 'settings' | 'about' | 'account' | 'notifications';
const prompts = ['i have a lot on my mind', 'tell me something funny', 'help me find a little focus'];
const extraPrompts = ['i feel a little lost', 'something good happened today', 'i just want to talk'];
const white = '#f4f3ef';

function Pill({ label, onPress, outline = false, disabled = false, icon }: { label: string; onPress: () => void; outline?: boolean; disabled?: boolean; icon?: IconName }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.pill, outline && styles.outline, disabled && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}>
    <Text style={[styles.pillText, outline && { color: white }]}>{label}</Text>{icon && <Icon name={icon} color={outline ? white : '#080808'} size={19} />}
  </Pressable>;
}
function CircleButton({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.circle, pressed && { backgroundColor: '#242424' }]}><Icon name={name} /></Pressable>;
}
function Back({ onPress }: { onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={onPress} style={styles.back}><Icon name="back" size={19} /><Text style={styles.body}>back</Text></Pressable>;
}
function VibeChips({ value, onChange }: { value: Vibe[]; onChange: (v: Vibe[]) => void }) {
  return <View style={styles.chips}>{VIBES.map(v => <Pressable key={v} accessibilityRole="checkbox" accessibilityState={{ checked: value.includes(v) }} onPress={() => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v])} style={({ pressed }) => [styles.chip, value.includes(v) && styles.chipSelected, pressed && { opacity: 0.65 }]}><Text style={[styles.chipText, value.includes(v) && { color: '#080808' }]}>{v}</Text></Pressable>)}</View>;
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({ Zono: require('./assets/fonts/Geist-Regular.ttf'), ZonoMedium: require('./assets/fonts/Geist-Medium.ttf') });
  return <SafeAreaProvider><StatusBar style="light" />{fontsLoaded || fontError ? connectedMode ? <ConnectedRoot>{cloud => <Companion cloud={cloud}/>}</ConnectedRoot> : <Companion /> : <View style={styles.loading}><ActivityIndicator color={white} /></View>}</SafeAreaProvider>;
}

function Companion({ cloud }: { cloud?: CloudController }) {
  const { width } = useWindowDimensions();
  const desktop = width >= 980;
  const [localState, setState] = useState<State>(initialState);
  const state = cloud?.state ?? localState;
  const [localReady, setReady] = useState(false);
  const ready = cloud ? cloud.ready : localReady;
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [localError, setError] = useState('');
  const error = localError || cloud?.error || '';
  const [screen, setScreen] = useState<Screen>('welcome');
  const [name, setName] = useState('');
  const [vibes, setVibes] = useState<Vibe[]>(['friendly', 'thoughtful']);
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<'all' | string | null>(null);
  const scroll = useRef<ScrollView>(null);
  const sending = useRef(false);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loaded = useRef(false);
  const [vibeReturn, setVibeReturn] = useState<Screen>('chat');

  useEffect(() => {
    if (cloud) return;
    let alive = true;
    loadState().then(s => {
      if (!alive) return;
      setState(s); setName(s.name); setVibes(s.vibes); setScreen(s.onboarded ? 'chat' : 'welcome');
    }).catch(() => {
      if (!alive) return;
      setStorageBlocked(true); setError('Saved data could not be opened. You can retry without replacing it.');
    }).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; if (timer.current) clearTimeout(timer.current); };
  }, []);
  useEffect(() => {
    if (cloud || !ready || storageBlocked) return;
    if (!loaded.current) { loaded.current = true; return; }
    saveState(state).catch(() => setError('Changes could not be saved on this device. Keep this app open and retry saving.'));
  }, [state, ready, storageBlocked]);
  useEffect(() => {
    if (cloud?.ready) { setName(cloud.state.name); setVibes(cloud.state.vibes); setScreen(cloud.state.onboarded ? 'chat' : 'vibes'); }
  }, [cloud?.ready]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menu) { setMenu(false); return true; }
      if (screen !== 'chat' && screen !== 'welcome') { setScreen(state.onboarded ? 'chat' : 'welcome'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [menu, screen, state.onboarded]);

  const conversation = state.conversations.find(c => c.id === state.activeId);
  const messages = conversation?.messages ?? [];
  const reply = cloud?.ai?.reply;
  const waiting = reply?.status === 'queued' || reply?.status === 'generating';
  const locked = pending || waiting || (!!cloud && !cloud.ai);
  const canRetry = !!cloud?.ai?.enabled && (reply?.status === 'failed' || reply?.status === 'limited');
  const composerNote = !cloud ? 'LOCAL DEMO · SCRIPTED REPLIES' : !cloud.ai ? 'CONNECTING …' :
    cloud.ai.enabled ? 'AI replies via OpenRouter use recent messages in this chat.' : 'Messages are saved. AI replies are off.';
  function cancelReply() {
    generation.current += 1; sending.current = false; setPending(false);
    if (timer.current) clearTimeout(timer.current);
  }
  function newChat() { cancelReply(); setDraft(''); if (cloud) cloud.select(null); else setState(s => ({ ...s, activeId: null })); setScreen('chat'); setMenu(false); }
  function send(text = draft) {
    const value = text.trim();
    if (!value || locked || sending.current || storageBlocked) return;
    sending.current = true; setPending(true); setDraft('');
    if (cloud) {
      const token = generation.current;
      void cloud.send(value).catch(() => { if (token === generation.current) setDraft(current => current || value); }).finally(() => { if (token === generation.current) { sending.current = false; setPending(false); } });
      return;
    }
    const c = conversation ?? createConversation();
    const token = generation.current;
    const response = demoReply(value, state.vibes, c.messages.filter(m => m.role === 'user').length);
    setState(s => appendMessage({ ...s, activeId: c.id, conversations: s.conversations.some(x => x.id === c.id) ? s.conversations : [c, ...s.conversations] }, c.id, { id: id(), role: 'user', text: value.slice(0, 4000), createdAt: Date.now() }));
    timer.current = setTimeout(() => {
      if (token !== generation.current) return;
      setState(s => appendMessage(s, c.id, { id: id(), role: 'assistant', text: response, createdAt: Date.now() }));
      sending.current = false; setPending(false);
    }, 650);
  }
  function finishVibes() {
    if (cloud) { void cloud.save({ name: name.trim(), vibes }).then(() => setScreen(state.onboarded ? vibeReturn : 'chat')).catch(() => setError('Your preferences could not be saved. Please try again.')); return; }
    setState(s => ({ ...s, onboarded: true, name: name.trim(), vibes }));
    setScreen(state.onboarded ? vibeReturn : 'chat');
  }
  function editVibes(from: Screen) { setVibes(state.vibes); setVibeReturn(from); setScreen('vibes'); setMenu(false); }
  function removeConfirmed() {
    cancelReply();
    if (cloud && confirm && confirm !== 'all') { void cloud.remove(confirm).then(() => setConfirm(null)).catch(() => setError('The conversation could not be deleted. Try again.')); return; }
    setState(s => ({ ...s, conversations: confirm === 'all' ? [] : s.conversations.filter(c => c.id !== confirm), activeId: confirm === 'all' || s.activeId === confirm ? null : s.activeId }));
    setConfirm(null);
  }
  async function retryStorage() {
    if (cloud) { setError(''); cloud.clearError(); return; }
    try {
      if (storageBlocked) {
        const s = await loadState(); setState(s); setName(s.name); setVibes(s.vibes); setStorageBlocked(false); setScreen(s.onboarded ? 'chat' : 'welcome');
      } else await saveState(state);
      setError('');
    } catch { setError('Storage is still unavailable. Your existing saved data has been left in place.'); }
  }

  const app = <SafeAreaView style={styles.safe}>
    {!ready ? <View style={styles.loading}><Mark /><ActivityIndicator color={white} /></View> : <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {error !== '' && <View style={styles.error} accessibilityRole="alert"><Text style={styles.small}>{error}</Text><Pressable accessibilityRole="button" onPress={retryStorage}><Text style={[styles.small, { textDecorationLine: 'underline', color: white }]}>{cloud ? 'dismiss' : 'retry'}</Text></Pressable></View>}

      {screen === 'welcome' && <ScrollView style={styles.flex} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={styles.welcomeTop}><Text style={styles.wordmark}>zono</Text><Text style={styles.eyebrow}>A LITTLE SPACE FOR YOU</Text></View>
        <View style={styles.welcomeArt}><View style={styles.orbitOne}/><View style={styles.orbitTwo}/><Mark size={220}/><Text style={styles.artNote}>come as you are.</Text></View>
        <View style={styles.welcomeBottom}><Text style={styles.hero}>i am here.{ '\n' }beside you.</Text><Text style={[styles.muted, { marginTop: 16, marginBottom: 30 }]}>For the big feelings, little thoughts,{ '\n' }and everything in between.</Text><Pill label="this is my first time" icon="arrow" onPress={() => setScreen('profile')} disabled={storageBlocked}/><View style={{ height: 12 }}/><Pill label="take a look around" outline onPress={() => { setName(''); setScreen('vibes'); }} disabled={storageBlocked}/><Text style={styles.footnote}>a local prototype · no account needed</Text></View>
      </ScrollView>}

      {screen === 'profile' && <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"><Back onPress={() => setScreen('welcome')}/><Text style={styles.pageTitle}>nice to{ '\n' }meet you.</Text><Text style={[styles.muted, { marginBottom: 40 }]}>What would you like me to call you?</Text><TextInput accessibilityLabel="Your name" placeholder="your name" placeholderTextColor="#777" value={name} onChangeText={setName} maxLength={40} autoComplete="given-name" style={styles.input} returnKeyType="next" onSubmitEditing={() => { if (name.trim()) setScreen('vibes'); }}/><Text style={[styles.small, { marginTop: 16, marginBottom: 32 }]}>Just a name. You can change it any time.</Text><Pill label="let’s get to know each other" onPress={() => setScreen('vibes')} disabled={!name.trim()} icon="arrow"/></ScrollView>}

      {screen === 'vibes' && <View style={styles.flex}>
        <View style={styles.pageTop}><Back onPress={() => setScreen(state.onboarded ? vibeReturn : name ? 'profile' : 'welcome')}/></View>
        <ScrollView contentContainerStyle={styles.vibeContent}><Mark size={130}/><Text style={styles.centerTitle}>pick your{ '\n' }friend’s vibes.</Text><Text style={[styles.muted, { textAlign: 'center', marginBottom: 30 }]}>A little like you. A little what you need.</Text><VibeChips value={vibes} onChange={setVibes}/><Text style={[styles.small, { textAlign: 'center', marginTop: 24 }]}>pick a few. change them whenever.</Text></ScrollView>
        <View style={styles.bottom}><Pill label={state.onboarded ? 'save my vibes' : 'let’s chat'} icon="arrow" onPress={finishVibes} disabled={vibes.length === 0}/></View>
      </View>}

      {screen === 'chat' && <View style={styles.flex}>
        <View style={styles.chatHeader}><CircleButton name="menu" label="Open menu" onPress={() => setMenu(true)}/><View style={{ alignItems: 'center' }}><Text style={styles.wordmark}>zono</Text><Text style={styles.headerNote}>a little room to be you</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Change companion vibes" style={styles.circle} onPress={() => editVibes('chat')}><Mark size={37}/></Pressable></View>
        {messages.length === 0 ? <ScrollView contentContainerStyle={styles.emptyChat} keyboardShouldPersistTaps="handled">
          <View style={styles.chatHello}><Mark size={105}/><Text style={styles.greeting}>{state.name ? `hey, ${state.name.toLowerCase()}.` : 'hey, you.'}</Text><Text style={styles.chatQuestion}>what would you{ '\n' }like to talk about?</Text></View>
          <View style={styles.promptList}>{[...prompts, ...(more ? extraPrompts : [])].map(p => <Pressable key={p} accessibilityRole="button" disabled={locked} onPress={() => send(p)} style={({ pressed }) => [styles.prompt, pressed && { backgroundColor: '#1d1d1d' }]}><Text style={styles.promptText}>{p}</Text><Text style={styles.promptArrow}>↗</Text></Pressable>)}<Pressable accessibilityRole="button" onPress={() => setMore(!more)} style={styles.more}><Text style={styles.small}>{more ? 'a little less −' : 'a few more + '}</Text></Pressable></View>
        </ScrollView> : <ScrollView ref={scroll} style={styles.flex} contentContainerStyle={styles.messageList} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
          <Text style={styles.dateLabel}>{messages[0] ? new Date(messages[0].createdAt).toLocaleDateString() : 'YOUR OWN LITTLE SPACE'}</Text>{cloud?.olderMessages && <Pill label="earlier messages" outline onPress={cloud.olderMessages}/>}{messages.map(m => <View key={m.id} style={[styles.message, m.role === 'user' ? styles.userMessage : styles.assistantMessage]}><Text selectable style={[styles.messageText, m.role === 'assistant' && { color: '#101010' }]}>{m.text}</Text></View>)}
          {(pending || waiting) && <View accessibilityLiveRegion="polite" style={[styles.message, styles.assistantMessage]}>
            <Text style={[styles.messageText, { color: '#303030' }]}>{cloud && pending ? 'saving your thought …' : 'thinking a little …'}</Text>
          </View>}
          {canRetry && !pending && <View style={{ gap: 10 }}>
            <Text accessibilityRole="alert" style={styles.muted}>{reply?.status === 'limited'
              ? 'Your message is saved. Please wait a minute before trying again.'
              : 'Your message is saved. ZONO couldn’t reply this time.'}</Text>
            <Pill label="try reply again" outline onPress={() => void cloud?.retryReply()}/>
          </View>}
        </ScrollView>}
        <View style={styles.composerSection}>
          <View style={styles.composer}>
            <TextInput accessibilityLabel="Message zono" value={draft} onChangeText={setDraft} placeholder="a thought, a feeling, anything …" placeholderTextColor="#8b8b89" style={styles.composerInput} maxLength={4000} multiline blurOnSubmit={false}/>
            <Pressable accessibilityRole="button" accessibilityLabel="Send message" accessibilityState={{ disabled: !draft.trim() || locked }}
              disabled={!draft.trim() || locked} onPress={() => send()}
              style={({ pressed }) => [styles.send, (!draft.trim() || locked) && { backgroundColor: '#292929' }, pressed && { opacity: 0.7 }]}>
              {locked ? <ActivityIndicator size="small" color="#888"/> : <Icon name="arrow" size={20} color={draft.trim() ? '#111' : '#888'}/>}
            </Pressable>
          </View>
          <Text style={[styles.composerNote, cloud && { fontSize: 11, lineHeight: 16, letterSpacing: 0 }]}>{composerNote}</Text>
        </View>
      </View>}

      {screen === 'history' && <View style={styles.flex}><View style={styles.pageTop}><Back onPress={() => setScreen('chat')}/><Text style={styles.pageTitle}>our conversations.</Text><Text style={[styles.muted, { marginBottom: 24 }]}>Little thoughts, kept in one place.</Text><View style={styles.search}><Icon name="search" size={19} color="#888"/><TextInput accessibilityLabel="Search conversations" placeholder="find a conversation" placeholderTextColor="#777" value={search} onChangeText={setSearch} style={[styles.body, styles.flex]}/></View></View><ScrollView contentContainerStyle={styles.historyList}>{state.conversations.length === 0 && <View style={styles.emptyHistory}><Mark size={80}/><Text style={styles.muted}>a fresh page, waiting for you.</Text></View>}{state.conversations.filter(c => `${c.title} ${c.messages.map(m => m.text).join(' ')}`.toLowerCase().includes(search.toLowerCase())).sort((a,b) => b.updatedAt - a.updatedAt).map(c => <View key={c.id} style={styles.historyRow}><Pressable accessibilityRole="button" onPress={() => { cancelReply(); setDraft(''); if (cloud) cloud.select(c.id); else setState(s => ({ ...s, activeId: c.id })); setScreen('chat'); }} style={styles.flex}><Text numberOfLines={1} style={styles.historyTitle}>{c.title}</Text><Text style={styles.small}>{new Date(c.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · {cloud ? 'saved conversation' : `${c.messages.length} messages`}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Delete ${c.title}`} onPress={() => setConfirm(c.id)} style={styles.deleteButton}><Icon name="trash" size={18} color="#9c9c99"/></Pressable></View>)}{search && !state.conversations.some(c => `${c.title} ${c.messages.map(m => m.text).join(' ')}`.toLowerCase().includes(search.toLowerCase())) ? <Text style={styles.muted}>no conversations found.</Text> : null}</ScrollView>{cloud?.moreThreads && <View style={styles.bottom}><Pill label="more conversations" outline onPress={cloud.moreThreads}/></View>}<View style={styles.bottom}><Pill label="a new conversation" icon="plus" onPress={newChat}/></View></View>}

      {screen === 'settings' && (cloud ? <SettingsPanel cloud={cloud} onBack={() => setScreen('chat')} onRoute={route => { if (route === 'vibes') editVibes('settings'); else setScreen(route); }}/> : <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"><Back onPress={() => setScreen('chat')}/><Text style={styles.pageTitle}>make it yours.</Text><Text style={[styles.muted, { marginBottom: 36 }]}>Your space. Your way.</Text><Text style={styles.fieldLabel}>WHAT SHOULD I CALL YOU?</Text><TextInput accessibilityLabel="Edit your name" placeholder="your name" placeholderTextColor="#777" value={name} onChangeText={setName} maxLength={40} style={styles.input}/><Pressable accessibilityRole="button" onPress={() => editVibes('settings')} style={[styles.settingRow, { marginTop: 24 }]}><View><Text style={styles.body}>your companion’s vibes</Text><Text style={[styles.small, { marginTop: 6 }]}>{state.vibes.join(' · ')}</Text></View><Icon name="back" size={17}/></Pressable>{cloud ? <Text style={[styles.small, { marginVertical: 22 }]}>Conversations are saved to your account. Delete individual conversations from history.</Text> : <View style={styles.settingRow}><View style={{ flex: 1, paddingRight: 16 }}><Text style={styles.body}>remember conversations</Text><Text style={[styles.small, { marginTop: 6 }]}>Saved locally on this device. Turning off removes saved chat history; open chats remain until you close the app.</Text></View><Switch accessibilityLabel="Remember conversations on this device" value={state.rememberChats} onValueChange={v => setState(s => ({ ...s, rememberChats: v }))} trackColor={{ false: '#333', true: '#e0e0db' }} thumbColor={state.rememberChats ? '#161616' : '#969696'}/></View>}<Pressable accessibilityRole="button" onPress={() => setScreen('about')} style={styles.settingRow}><Text style={styles.body}>about this little space</Text><Icon name="plus" size={18}/></Pressable><View style={{ marginTop: 32 }}><Pill label="save my name" onPress={() => { setState(s => ({ ...s, name: name.trim() })); setScreen('chat'); }}/><View style={{ height: 14 }}/>{!cloud && <Pill label="clear all conversations" outline onPress={() => setConfirm('all')} disabled={state.conversations.length === 0}/>}</View><Text style={styles.footnote}>zono · prototype 0.1</Text></ScrollView>)}

      {cloud && screen === 'account' && <AccountPanel cloud={cloud} onBack={() => setScreen('settings')}/>}
      {cloud && screen === 'notifications' && <NotificationsPanel cloud={cloud} onBack={() => setScreen('settings')}/>}

      {screen === 'about' && <ScrollView contentContainerStyle={styles.page}><Back onPress={() => setScreen('settings')}/><View style={{ alignSelf: 'center', marginTop: 44 }}><Mark size={140}/></View><Text style={styles.pageTitle}>a little honesty.</Text><Text style={[styles.muted, { lineHeight: 26 }]}>{cloud ? 'Clerk handles sign-in and verification. Convex stores your account preferences and conversations. When AI replies are on, OpenRouter and the model provider receive recent messages from this chat and your selected vibes. Messages saved while AI is off stay out of future AI requests. Voice messages and push delivery are still in development. You can delete conversations from history.' : 'This is a local demonstration with scripted replies. Names and conversations are stored on this device. Sign-in and cloud storage are available in connected mode.'}{ '\n\n' }ZONO is not a person or a mental health professional. For urgent help, reach out to someone you trust or local emergency services.</Text><Text style={[styles.small, { marginTop: 32 }]}>Visual reference: ZONO AI Companion App UX/UI Case Study on Behance. This prototype is not affiliated with the original designer.</Text></ScrollView>}
    </KeyboardAvoidingView>}

    <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}><View style={styles.modalLayer}><Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={StyleSheet.absoluteFill} onPress={() => setMenu(false)}/><View style={styles.menu} accessibilityViewIsModal><View style={styles.menuHead}><Text style={styles.wordmark}>zono</Text><CircleButton name="close" label="Close menu" onPress={() => setMenu(false)}/></View><Text style={[styles.muted, { marginTop: 16, marginBottom: 36 }]}>a familiar little corner.</Text><Pill label="new conversation" icon="plus" onPress={newChat}/>{[['our conversations', 'history', 'chat'], ['make it yours', 'settings', 'settings']] .map(([label, dest, icon]) => <Pressable key={dest} accessibilityRole="button" onPress={() => { setScreen(dest as Screen); setMenu(false); }} style={styles.menuLink}><Icon name={icon as IconName}/><Text style={styles.body}>{label}</Text></Pressable>)}<View style={{ flex: 1 }}/><Mark size={75}/><Text style={[styles.small, { marginTop: 14 }]}>no perfect words needed.</Text><Text style={styles.footnote}>{cloud ? 'SIGNED IN · DEVELOPMENT' : 'LOCAL DEMO'}</Text></View></View></Modal>

    <Modal visible={confirm !== null} transparent animationType="fade" onRequestClose={() => setConfirm(null)}><View style={styles.confirmBackdrop}><View style={styles.confirmBox} accessibilityViewIsModal><Text style={styles.confirmTitle}>{confirm === 'all' ? 'a clean slate?' : 'let this one go?'}</Text><Text style={[styles.muted, { marginVertical: 20 }]}>This permanently deletes {confirm === 'all' ? 'all conversations' : 'this conversation'} from {cloud ? 'your account' : 'this app'}.</Text><Pill label="delete" onPress={removeConfirmed}/><View style={{ height: 12 }}/><Pill label="keep it" outline onPress={() => setConfirm(null)}/></View></View></Modal>
  </SafeAreaView>;

  return <View style={styles.canvas}>{desktop && <View style={styles.editorial}><View style={styles.desktopBrand}><Mark size={49}/><Text style={styles.desktopWordmark}>zono</Text></View><View><Text style={styles.eyebrow}>YOUR EVERYDAY AI COMPANION</Text><Text style={styles.editorialTitle}>a little space.{ '\n' }just for you.</Text><Text style={styles.editorialText}>Life gets loud.{ '\n' }Here, you can just be.</Text><View style={styles.editorialLine}/><Text style={styles.editorialCaption}>big feelings. small thoughts. all welcome.</Text></View><Text style={styles.desktopFooter}>COME AS YOU ARE.               STAY A LITTLE.</Text></View>}<View style={[styles.appFrame, desktop && styles.desktopFrame]}>{desktop && <View style={styles.phoneTop}><View style={styles.earpiece}/></View>}{app}{desktop && <View style={styles.phoneBottom}><View style={styles.homeIndicator}/></View>}</View>{desktop && <Text style={styles.previewLabel}>A QUIETER KIND OF CONNECTION.</Text>}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: '#050505' }, loading: { flex: 1, backgroundColor: '#050505', alignItems: 'center', justifyContent: 'center', gap: 24 },
  canvas: { flex: 1, backgroundColor: '#10100f', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  appFrame: { flex: 1, height: '100%', backgroundColor: '#050505', maxWidth: 660 },
  desktopFrame: { flex: 0, width: 402, height: '92%', maxHeight: 852, borderRadius: 43, borderWidth: 1, borderColor: '#373734', overflow: 'hidden', marginRight: 80 },
  phoneTop: { height: 26, alignItems: 'center', justifyContent: 'center' }, earpiece: { width: 68, height: 5, backgroundColor: '#20201e', borderRadius: 6 },
  phoneBottom: { height: 23, alignItems: 'center', justifyContent: 'center' }, homeIndicator: { width: 105, height: 4, borderRadius: 4, backgroundColor: '#d8d8d2' },
  editorial: { maxWidth: 650, flex: 1, alignSelf: 'stretch', paddingTop: 54, paddingBottom: 42, paddingHorizontal: 62, justifyContent: 'space-between' },
  desktopBrand: { flexDirection: 'row', alignItems: 'center', gap: 6 }, desktopWordmark: { color: white, fontFamily: 'ZonoMedium', fontSize: 37, letterSpacing: -2 },
  editorialTitle: { color: white, fontFamily: 'Zono', fontSize: 66, lineHeight: 72, letterSpacing: -3.8, marginTop: 22 },
  editorialText: { color: '#999a93', fontFamily: 'Zono', fontSize: 19, lineHeight: 29, marginTop: 28 }, editorialLine: { width: 44, height: 1, backgroundColor: '#6d6d65', marginVertical: 30 },
  editorialCaption: { color: '#a3a39c', fontFamily: 'Zono', fontSize: 12 }, desktopFooter: { color: '#77776f', fontSize: 9, letterSpacing: 1.7, fontFamily: 'Zono' },
  previewLabel: { position: 'absolute', bottom: 11, right: 130, color: '#77776f', fontSize: 8, letterSpacing: 2, fontFamily: 'Zono' },
  wordmark: { fontFamily: 'ZonoMedium', fontSize: 29, color: white, letterSpacing: -1.5 }, eyebrow: { fontFamily: 'Zono', color: '#9c9c93', fontSize: 9, letterSpacing: 2.1 },
  welcomeTop: { paddingHorizontal: 28, paddingTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  welcomeArt: { flex: 1, minHeight: 180, maxHeight: 350, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  orbitOne: { position: 'absolute', width: 270, height: 270, borderWidth: 1, borderColor: '#20201d', borderRadius: 140, transform: [{ scaleY: 0.7 }, { rotate: '-28deg' }] },
  orbitTwo: { position: 'absolute', width: 330, height: 330, borderWidth: 1, borderColor: '#171715', borderRadius: 180, transform: [{ scaleY: 0.7 }, { rotate: '-28deg' }] },
  artNote: { color: '#88887f', fontFamily: 'Zono', fontSize: 11, marginTop: -16, transform: [{ rotate: '-8deg' }] },
  welcomeBottom: { paddingHorizontal: 29, paddingBottom: 10 }, hero: { fontFamily: 'Zono', color: white, fontSize: 48, lineHeight: 52, letterSpacing: -2.4 },
  muted: { color: '#a5a59f', fontSize: 15, lineHeight: 22, fontFamily: 'Zono' }, body: { color: white, fontFamily: 'Zono', fontSize: 15 }, small: { color: '#9b9b94', fontFamily: 'Zono', fontSize: 11, lineHeight: 17 },
  footnote: { color: '#85857e', fontSize: 9, textAlign: 'center', marginTop: 22, marginBottom: 10, fontFamily: 'Zono', letterSpacing: 0.5 },
  pill: { backgroundColor: white, minHeight: 51, paddingHorizontal: 23, borderRadius: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: white, gap: 8 },
  pillText: { flex: 1, textAlign: 'center', color: '#141413', fontSize: 14, fontFamily: 'ZonoMedium' }, outline: { backgroundColor: 'transparent', borderColor: '#7b7b75' },
  page: { paddingHorizontal: 27, paddingTop: 14, paddingBottom: 36, flexGrow: 1 }, pageTop: { paddingHorizontal: 27, paddingTop: 14 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 44 },
  pageTitle: { fontFamily: 'Zono', fontSize: 38, color: white, lineHeight: 44, letterSpacing: -1.8, marginTop: 36, marginBottom: 18 },
  input: { minHeight: 53, borderRadius: 30, borderWidth: 1, borderColor: '#686861', paddingHorizontal: 21, color: white, fontFamily: 'Zono', fontSize: 15 },
  fieldLabel: { color: '#95958e', fontFamily: 'Zono', fontSize: 9, letterSpacing: 1.7, marginBottom: 13 },
  vibeContent: { flexGrow: 1, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', paddingVertical: 20 },
  centerTitle: { fontFamily: 'Zono', color: white, fontSize: 35, lineHeight: 41, letterSpacing: -1, textAlign: 'center', marginTop: 24, marginBottom: 15 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, maxWidth: 380 }, chip: { borderWidth: 1, borderColor: '#8a8a83', borderRadius: 28, paddingVertical: 11, paddingHorizontal: 22 }, chipSelected: { backgroundColor: '#e0e0da', borderColor: '#e0e0da' }, chipText: { fontFamily: 'Zono', color: white, fontSize: 14 },
  bottom: { paddingHorizontal: 27, paddingBottom: 17, paddingTop: 18 }, circle: { width: 45, height: 45, borderRadius: 30, borderWidth: 1, borderColor: '#66665f', alignItems: 'center', justifyContent: 'center' },
  chatHeader: { paddingHorizontal: 23, paddingTop: 12, paddingBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerNote: { color: '#898980', fontSize: 9, fontFamily: 'Zono', marginTop: 2 },
  emptyChat: { flexGrow: 1, justifyContent: 'space-between', paddingHorizontal: 25, paddingBottom: 12 }, chatHello: { alignItems: 'center', paddingTop: 12, paddingBottom: 25 }, greeting: { color: '#96968f', fontFamily: 'Zono', fontSize: 12, marginTop: 16, marginBottom: 15 },
  chatQuestion: { fontSize: 32, lineHeight: 40, letterSpacing: -1.2, color: '#dfdfd8', fontFamily: 'Zono', textAlign: 'center' }, promptList: { gap: 10 }, prompt: { borderWidth: 1, borderColor: '#55554f', borderRadius: 30, paddingHorizontal: 20, minHeight: 47, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }, promptText: { color: '#c1c1ba', fontSize: 13, fontFamily: 'Zono', flex: 1 }, promptArrow: { color: '#94948a', fontSize: 18 }, more: { alignSelf: 'center', minHeight: 35, justifyContent: 'center' },
  composerSection: { paddingHorizontal: 21, paddingTop: 12, paddingBottom: 8 }, composer: { borderColor: '#77776e', borderWidth: 1, borderRadius: 30, padding: 6, paddingLeft: 18, flexDirection: 'row', alignItems: 'flex-end', gap: 6 }, composerInput: { flex: 1, fontFamily: 'Zono', fontSize: 13, lineHeight: 21, color: white, minHeight: 37, maxHeight: 120, paddingVertical: 8 }, send: { width: 37, height: 37, backgroundColor: white, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, composerNote: { color: '#8e8e85', fontFamily: 'Zono', fontSize: 8, letterSpacing: 1.1, textAlign: 'center', marginTop: 11 },
  messageList: { padding: 24, gap: 22, paddingBottom: 26 }, dateLabel: { textAlign: 'center', fontSize: 8, letterSpacing: 1.3, fontFamily: 'Zono', color: '#8d8d82', marginVertical: 10 }, message: { maxWidth: '88%', paddingVertical: 14, paddingHorizontal: 17, borderRadius: 24 }, userMessage: { borderWidth: 1, borderColor: '#89897f', alignSelf: 'flex-end', borderBottomRightRadius: 5 }, assistantMessage: { backgroundColor: '#e8e8e1', alignSelf: 'flex-start', borderBottomLeftRadius: 5 }, messageText: { color: white, fontFamily: 'Zono', fontSize: 14, lineHeight: 22 },
  search: { borderWidth: 1, borderColor: '#55554f', borderRadius: 30, minHeight: 49, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }, historyList: { padding: 27, flexGrow: 1 }, historyRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 21, borderBottomWidth: 1, borderBottomColor: '#272724' }, historyTitle: { color: white, fontFamily: 'Zono', fontSize: 15, marginBottom: 7 }, deleteButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }, emptyHistory: { alignItems: 'center', gap: 16, marginTop: 70 },
  settingRow: { paddingVertical: 22, minHeight: 68, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: '#292926' },
  modalLayer: { flex: 1, backgroundColor: '#000b', alignItems: 'center' }, menu: { alignSelf: 'flex-start', height: '100%', width: '87%', maxWidth: 380, padding: 28, paddingTop: 55, backgroundColor: '#111110', borderRightWidth: 1, borderRightColor: '#37372f' }, menuHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, menuLink: { minHeight: 67, flexDirection: 'row', gap: 16, alignItems: 'center', borderBottomWidth: 1, borderColor: '#30302a', marginTop: 14 },
  confirmBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000b', padding: 24 }, confirmBox: { padding: 28, borderWidth: 1, borderColor: '#55554f', borderRadius: 28, backgroundColor: '#171715', width: '100%', maxWidth: 390 }, confirmTitle: { fontSize: 29, color: white, fontFamily: 'Zono', letterSpacing: -1 }, error: { backgroundColor: '#373126', padding: 13, gap: 8 },
});
