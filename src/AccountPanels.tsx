import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useUser } from '@clerk/expo';
import { useAction } from 'convex/react';
import * as ImagePicker from 'expo-image-picker';
import type { PhoneNumberResource } from '@clerk/shared/types';
import { api } from '../convex/_generated/api';
import { authErrorMessage, internationalPhone } from './authValidation';
import { validateMedia } from './mediaPolicy';
import type { CloudController } from './CloudWorkspace';
import { Icon, Mark } from './Mark';

function Back({ onPress }: { onPress: () => void }) { return <Pressable accessibilityRole="button" onPress={onPress} style={s.back}><Icon name="back" size={18}/><Text style={s.text}>back</Text></Pressable>; }
function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) { return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, disabled && { opacity: 0.4 }]}><Text style={s.buttonText}>{label}</Text></Pressable>; }

export function AccountPanel({ cloud, onBack }: { cloud: CloudController; onBack: () => void }) {
  const { user } = useUser();
  const [name, setName] = useState(cloud.state.name);
  const [phoneMode, setPhoneMode] = useState(false);
  const [phone, setPhone] = useState('');
  const [prefix, setPrefix] = useState('+250');
  const [pendingPhone, setPendingPhone] = useState<PhoneNumberResource | null>(null);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const abort = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const requestUpload = useAction(api.media.requestUpload);
  const finishUpload = useAction(api.media.finishUpload);
  const cancelUpload = useAction(api.media.cancelUpload);
  const avatarUrl = useAction(api.media.avatarUrl);
  useEffect(() => {
    let live = true;
    const refresh = () => { void avatarUrl({}).then(url => { if (live) setAvatar(url); }).catch(() => {}); };
    refresh(); const interval = setInterval(refresh, 4 * 60000);
    return () => { live = false; clearInterval(interval); abort.current?.abort(); };
  }, [avatarUrl]);
  useEffect(() => { if (cooldown <= 0) return; const timer = setTimeout(() => setCooldown(n => Math.max(0,n-1)),1000); return () => clearTimeout(timer); }, [cooldown]);
  async function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (e) { setError(authErrorMessage(e)); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function chooseAvatar() {
    await run(async () => {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1,1], quality: 0.85 });
      if (result.canceled) return;
      const asset = result.assets[0];
      const local = await fetch(asset.uri);
      const blob = await local.blob();
      const policy = validateMedia('avatar', asset.mimeType || blob.type || 'image/jpeg', blob.size);
      const pending = await requestUpload({ kind: 'avatar', ...policy });
      const controller = new AbortController(); abort.current = controller; setUploading(true);
      try {
        const response = await fetch(pending.url, { method: 'PUT', body: blob, headers: { 'Content-Type': pending.contentType }, signal: controller.signal });
        if (!response.ok) throw new Error('The image could not be uploaded. Please try again.');
        if (controller.signal.aborted) throw new Error('Upload cancelled.');
        setUploading(false);
        const finished = await finishUpload({ id: pending.id }); setAvatar(finished.url); setNotice('your avatar is saved.');
      } catch (e) { await cancelUpload({ id: pending.id }).catch(() => {}); throw e; }
      finally { setUploading(false); abort.current = null; }
    });
  }
  async function changePhone() {
    await run(async () => {
      if (!user) throw new Error('Please sign in again.');
      if (!pendingPhone) {
        const next = await user.createPhoneNumber({ phoneNumber: internationalPhone(prefix, phone) });
        await next.prepareVerification(); setPendingPhone(next); setCode(''); setCooldown(60);
      } else {
        if (!/^\d{6}$/.test(code)) throw new Error('Enter your six-digit verification code.');
        const verified = await pendingPhone.attemptVerification({ code });
        if (verified.verification.status !== 'verified') throw new Error('Your phone number has not been verified yet.');
        await user.update({ primaryPhoneNumberId: verified.id }); await user.reload();
        setPendingPhone(null); setPhoneMode(false); setPhone(''); setCode(''); setNotice('your phone number is updated.');
      }
    });
  }
  return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled"><Back onPress={phoneMode ? () => { setPhoneMode(false); setPendingPhone(null); setError(''); setCode(''); } : onBack}/>
    {phoneMode ? <><Text style={s.title}>{pendingPhone ? 'Write The\nCode' : 'Change Your\nPhone Number'}</Text>{pendingPhone ? <><Text style={s.small}>Verify the code before making this your primary number.</Text><TextInput accessibilityLabel="Phone verification code" value={code} onChangeText={v => setCode(v.replace(/\D/g,'').slice(0,6))} maxLength={6} keyboardType="number-pad" textContentType="oneTimeCode" style={[s.input,s.code]}/><Button label={cooldown ? `resend in ${cooldown}s` : 'resend code'} disabled={busy || cooldown > 0} onPress={() => void run(async () => { await pendingPhone.prepareVerification(); setCooldown(60); })}/></> : <View style={s.row}><TextInput accessibilityLabel="New phone number" placeholder="phone number" placeholderTextColor="#777" value={phone} onChangeText={setPhone} maxLength={24} keyboardType="phone-pad" style={[s.input,{ flex: 1 }]}/><TextInput accessibilityLabel="Country code" value={prefix} onChangeText={setPrefix} maxLength={5} style={[s.input,{ width: 85, textAlign: 'center', paddingHorizontal: 5 }]}/></View>}<Button label={pendingPhone ? 'verify & save' : 'next'} disabled={busy || (pendingPhone ? code.length !== 6 : !phone.trim())} onPress={() => void changePhone()}/></> : <>
      <Text style={s.title}>Your Account</Text><View style={s.avatar}>{avatar ? <Image source={{ uri: avatar }} style={s.avatarImage}/> : <Mark size={95}/>}</View><Button label={uploading ? 'uploading …' : 'change avatar'} onPress={() => void chooseAvatar()} disabled={busy}/>{uploading && <Button label="cancel upload" onPress={() => abort.current?.abort()}/>}
      <TextInput accessibilityLabel="Account name" placeholder="your name" placeholderTextColor="#777" value={name} onChangeText={setName} maxLength={60} style={s.input}/><View style={s.input}><Text style={[s.text,{ paddingVertical: 15 }]}>{user?.primaryPhoneNumber?.phoneNumber ?? 'no primary phone number'}</Text></View><Button label="change your phone number" onPress={() => { setError(''); setPhoneMode(true); }} disabled={busy}/><Button label="save" disabled={busy} onPress={() => void run(async () => { await cloud.save({ name: name.trim() }); setNotice('your name is saved.'); })}/>
    </>}{busy && <ActivityIndicator color="#fff"/>}{error !== '' && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}{notice !== '' && <Text accessibilityLiveRegion="polite" style={s.small}>{notice}</Text>}</ScrollView>;
}

export function NotificationsPanel({ cloud, onBack }: { cloud: CloudController; onBack: () => void }) {
  const [push, setPush] = useState(cloud.profile.pushNotifications);
  const [messages, setMessages] = useState(cloud.profile.newMessages);
  const [checkIns, setCheckIns] = useState(cloud.profile.checkIns);
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');
  return <ScrollView contentContainerStyle={s.page}><Back onPress={onBack}/><Text style={s.title}>Notifications &{ '\n' }Check Ins</Text>{[
    { label: 'push notifications', value: push, set: setPush }, { label: 'new messages', value: messages, set: setMessages }, { label: 'proactive check ins', value: checkIns, set: setCheckIns },
  ].map(item => <View key={item.label} style={s.setting}><Text style={s.text}>{item.label}</Text><Switch accessibilityLabel={item.label} value={item.value} onValueChange={item.set} disabled={busy} trackColor={{false:'#333',true:'#ddd'}} thumbColor="#111"/></View>)}<Text style={s.small}>These preferences are saved to your account. Device permissions and notification delivery are not connected yet.</Text><Button label={busy ? 'saving …' : 'save'} disabled={busy} onPress={() => { setBusy(true); setNotice(''); void cloud.save({ pushNotifications: push, newMessages: messages, checkIns }).then(() => setNotice('preferences saved.')).catch(() => setNotice('could not save. please try again.')).finally(() => setBusy(false)); }}/>{notice !== '' && <Text accessibilityLiveRegion="polite" style={s.small}>{notice}</Text>}</ScrollView>;
}
export function SettingsPanel({ cloud, onBack, onRoute }: { cloud: CloudController; onBack: () => void; onRoute: (route: 'account' | 'notifications' | 'about' | 'vibes') => void }) {
  const [error, setError] = useState('');
  return <ScrollView contentContainerStyle={s.page}><Back onPress={onBack}/><Text style={s.title}>Settings</Text>{[
    { label: 'account', route: 'account' as const }, { label: 'notifications & check ins', route: 'notifications' as const },
    { label: 'your companion’s vibes', route: 'vibes' as const }, { label: 'support', route: 'about' as const },
  ].map(item => <Pressable key={item.route} accessibilityRole="button" style={s.setting} onPress={() => onRoute(item.route)}><Text style={s.text}>{item.label}</Text><Icon name="plus" size={17}/></Pressable>)}<Button label="log out" onPress={() => { void cloud.signOut().catch(() => setError('Could not sign out. Please try again.')); }}/>{error !== '' && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}</ScrollView>;
}
const s = StyleSheet.create({ page: { padding: 27, gap: 20, flexGrow: 1 }, back: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, alignSelf: 'flex-start' }, title: { fontFamily:'ZonoMedium',fontSize:36,lineHeight:45,letterSpacing:-1.2,color:'#fff',marginTop:24,marginBottom:20 }, text: { fontFamily:'Zono',fontSize:14,color:'#eee' }, small: { fontFamily:'Zono',fontSize:12,color:'#aaa',lineHeight:20 }, input: { borderWidth:1,borderColor:'#777',borderRadius:32,minHeight:53,paddingHorizontal:20,fontFamily:'Zono',fontSize:14,color:'#fff' }, row:{flexDirection:'row',gap:12}, code:{textAlign:'center',letterSpacing:7,fontSize:22}, button:{minHeight:51,borderRadius:32,backgroundColor:'#fff',alignItems:'center',justifyContent:'center',paddingHorizontal:20}, buttonText:{fontFamily:'Zono',fontSize:14,color:'#111'}, avatar:{width:110,height:110,borderRadius:60,borderWidth:1,borderColor:'#777',alignItems:'center',justifyContent:'center',alignSelf:'center',overflow:'hidden'}, avatarImage:{width:110,height:110},error:{fontFamily:'Zono',fontSize:13,color:'#ff8c8c',lineHeight:21},setting:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',backgroundColor:'#191919',borderRadius:32,padding:17,gap:10} });
