import React, { useEffect, useRef, useState } from 'react';
import { useSignIn, useSignUp } from '@clerk/expo';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, Mark } from './Mark';
import { authErrorMessage, internationalPhone, validateNewPassword } from './authValidation';

type Step = 'welcome' | 'signin' | 'signup' | 'forgot' | 'code' | 'reset';
type Purpose = 'signup' | 'recovery' | 'mfa';
export function AuthFlow() {
  const { signIn, fetchStatus: signingIn } = useSignIn();
  const { signUp, fetchStatus: signingUp } = useSignUp();
  const [step, setStep] = useState<Step>('welcome');
  const [purpose, setPurpose] = useState<Purpose>('signup');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [prefix, setPrefix] = useState('+250');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const locked = useRef(false);
  const fetching = busy || signingIn === 'fetching' || signingUp === 'fetching';
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(n => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  function navigate(next: Step) { setError(''); setCode(''); setPassword(''); setConfirmation(''); setStep(next); }
  async function run(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try { await work(); } catch (e) { setError(authErrorMessage(e)); }
    finally { locked.current = false; setBusy(false); }
  }
  function check(result: { error: unknown }) { if (result.error) throw result.error; }
  const finalizeNavigation = async ({ session }: { session?: { currentTask?: unknown } | null }) => {
    if (session?.currentTask) setError('Your account requires an additional verification step. Complete it in your Clerk account portal before continuing.');
  };
  async function completeSignIn() {
    if (signIn.status === 'complete') { check(await signIn.finalize({ navigate: finalizeNavigation })); setPassword(''); }
    else if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
      if (!signIn.supportedSecondFactors?.some(f => f.strategy === 'phone_code')) throw new Error('An additional verification method is required. Use your Clerk account portal to complete it.');
      check(await signIn.mfa.sendPhoneCode()); setPurpose('mfa'); setCooldown(60); setStep('code'); setPassword('');
    } else throw new Error('Sign-in needs another step. Please check your account settings.');
  }
  async function submit() {
    await run(async () => {
      if (step === 'signin') {
        check(await signIn.password({ phoneNumber: internationalPhone(prefix, phone), password }));
        await completeSignIn();
      } else if (step === 'signup') {
        validateNewPassword(password);
        if (!name.trim()) throw new Error('Tell us your name first.');
        check(await signUp.password({ firstName: name.trim(), phoneNumber: internationalPhone(prefix, phone), password }));
        check(await signUp.verifications.sendPhoneCode()); setPurpose('signup'); setCooldown(60); setStep('code'); setPassword('');
      } else if (step === 'forgot') {
        check(await signIn.resetPasswordPhoneCode.sendCode({ phoneNumber: internationalPhone(prefix, phone) }));
        setPurpose('recovery'); setCooldown(60); setStep('code');
      } else if (step === 'code') {
        if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code from your message.');
        if (purpose === 'signup') {
          check(await signUp.verifications.verifyPhoneCode({ code }));
          if (signUp.status !== 'complete') throw new Error('Your account still needs information. Return to sign-up and check your details.');
          check(await signUp.finalize({ navigate: finalizeNavigation }));
        } else if (purpose === 'recovery') {
          check(await signIn.resetPasswordPhoneCode.verifyCode({ code }));
          if (signIn.status !== 'needs_new_password') throw new Error('The code could not complete password recovery. Please try again.');
          setStep('reset'); setCode('');
        } else { check(await signIn.mfa.verifyPhoneCode({ code })); await completeSignIn(); }
      } else if (step === 'reset') {
        validateNewPassword(password, confirmation);
        check(await signIn.resetPasswordPhoneCode.submitPassword({ password })); await completeSignIn();
      }
    });
  }
  async function resend() {
    if (cooldown > 0) return;
    await run(async () => {
      if (purpose === 'signup') check(await signUp.verifications.sendPhoneCode());
      else if (purpose === 'recovery') check(await signIn.resetPasswordPhoneCode.sendCode());
      else check(await signIn.mfa.sendPhoneCode());
      setCooldown(60);
    });
  }
  const title = { welcome: '', signin: 'Welcome\nBack', signup: 'Nice To\nMeet You', forgot: 'Forgot\nPassword', code: 'Write The\nCode', reset: 'Write New\nPassword' }[step];
  const phoneFields = <View style={s.phoneRow}><TextInput accessibilityLabel="Phone number" value={phone} onChangeText={setPhone} editable={!fetching} placeholder="phone number" placeholderTextColor="#777" keyboardType="phone-pad" textContentType="telephoneNumber" maxLength={24} style={[s.input, { flex: 1 }]} /><TextInput accessibilityLabel="Country code" value={prefix} onChangeText={setPrefix} editable={!fetching} maxLength={5} keyboardType="phone-pad" style={[s.input, s.prefix]}/></View>;
  return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><ScrollView style={s.flex} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    {step === 'welcome' ? <><View style={s.watermark}><Mark size={370} color="#303030"/></View><View style={s.welcomeCopy}><Text style={s.title}>I am Here{ '\n' }Beside You</Text><Action text="i have an account" outline onPress={() => navigate('signin')}/><Action text="this is my first time" onPress={() => navigate('signup')}/><Text style={s.caption}>DEVELOPMENT · CLERK PHONE AUTHENTICATION</Text></View></> : <>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" disabled={fetching} onPress={() => { if (step === 'code') { void signIn.reset(); void signUp.reset(); } navigate(step === 'forgot' || step === 'reset' ? 'signin' : step === 'code' ? purpose === 'signup' ? 'signup' : 'forgot' : 'welcome'); }} style={s.back}><Icon name="back" size={18}/><Text style={s.label}>back</Text></Pressable>
      <Text style={s.title}>{title}</Text>
      <View style={s.form}>
        {step === 'signup' && <TextInput accessibilityLabel="Your name" placeholder="your name" placeholderTextColor="#777" value={name} onChangeText={setName} maxLength={60} editable={!fetching} autoComplete="given-name" style={s.input}/>}
        {['signin','signup','forgot'].includes(step) && phoneFields}
        {['signin','signup','reset'].includes(step) && <View style={s.password}><TextInput accessibilityLabel={step === 'reset' ? 'New password' : 'Password'} style={[s.input, s.passwordInput]} placeholder="password" placeholderTextColor="#777" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} editable={!fetching} autoCapitalize="none" autoCorrect={false} maxLength={128} textContentType={step === 'signin' ? 'password' : 'newPassword'}/><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} style={s.show} onPress={() => setShowPassword(!showPassword)}><Text style={s.small}>{showPassword ? 'hide' : 'show'}</Text></Pressable></View>}
        {step === 'reset' && <TextInput accessibilityLabel="Confirm new password" style={s.input} placeholder="confirm the password" placeholderTextColor="#777" value={confirmation} onChangeText={setConfirmation} secureTextEntry={!showPassword} editable={!fetching} autoCapitalize="none" autoCorrect={false} maxLength={128} textContentType="newPassword"/>}
        {['signup','reset'].includes(step) && <Text style={s.small}>15 characters or more. A short phrase works well.</Text>}
        {step === 'code' && <><Text style={s.small}>Enter the six-digit code sent to your phone.</Text><TextInput accessibilityLabel="Six-digit verification code" style={[s.input, s.code, error ? s.invalid : null]} placeholder="○ ○ ○ ○ ○ ○" placeholderTextColor="#777" value={code} onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))} maxLength={6} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" editable={!fetching}/><Pressable accessibilityRole="button" disabled={cooldown > 0 || fetching} style={s.resend} onPress={() => void resend()}><Text style={s.small}>{cooldown > 0 ? `resend in ${cooldown}s` : 'resend the code'}</Text></Pressable></>}
        {error !== '' && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
        {step === 'signin' && <Pressable accessibilityRole="button" onPress={() => navigate('forgot')} style={s.resend}><Text style={s.small}>forgot password?</Text></Pressable>}
        <Action text={fetching ? 'one moment …' : step === 'code' ? 'verify' : step === 'reset' ? 'save password' : 'next'} disabled={fetching || (step === 'code' ? code.length !== 6 : step === 'reset' ? !password || !confirmation : !phone.trim() || (step !== 'forgot' && !password) || (step === 'signup' && !name.trim()))} onPress={() => void submit()}/>
        {fetching && <ActivityIndicator color="#fff"/>}
        {step === 'signup' && <><View nativeID="clerk-captcha"/><Pressable accessibilityRole="button" style={s.resend} onPress={() => navigate('signin')}><Text style={s.small}>have an account?</Text></Pressable></>}
      </View>
    </>}
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}
function Action({ text, onPress, disabled, outline }: { text: string; onPress: () => void; disabled?: boolean; outline?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, outline && s.outline, (disabled || pressed) && { opacity: disabled ? 0.4 : 0.7 }]}><Text style={[s.buttonText, outline && { color: '#fff' }]}>{text}</Text></Pressable>;
}
const s = StyleSheet.create({
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: '#000' }, content: { flexGrow: 1, padding: 28, paddingTop: 20, maxWidth: 460, width: '100%', alignSelf: 'center' }, back: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, alignSelf: 'flex-start' }, label: { color: '#ddd', fontFamily: 'Zono', fontSize: 15 }, title: { fontFamily: 'ZonoMedium', color: '#fff', fontSize: 42, lineHeight: 52, letterSpacing: -1.6, marginTop: 45, marginBottom: 42 }, form: { gap: 20 }, input: { minHeight: 53, borderRadius: 32, borderColor: '#737373', borderWidth: 1, color: '#fff', paddingHorizontal: 21, fontSize: 14, fontFamily: 'Zono' }, phoneRow: { flexDirection: 'row', gap: 14 }, prefix: { width: 88, textAlign: 'center', paddingHorizontal: 8 }, password: { position: 'relative' }, passwordInput: { paddingRight: 70 }, show: { position: 'absolute', right: 12, top: 5, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }, button: { backgroundColor: '#fff', borderRadius: 32, borderWidth: 1, borderColor: '#fff', minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 4 }, outline: { backgroundColor: 'transparent', borderColor: '#aaa' }, buttonText: { fontFamily: 'Zono', fontSize: 14, color: '#111' }, small: { color: '#b0b0b0', fontFamily: 'Zono', fontSize: 12, lineHeight: 19 }, error: { color: '#ff8c8c', fontFamily: 'Zono', fontSize: 13, lineHeight: 20 }, invalid: { borderColor: '#ff8c8c' }, code: { textAlign: 'center', letterSpacing: 7, fontSize: 22, minHeight: 61, paddingHorizontal: 8 }, resend: { minHeight: 44, justifyContent: 'center', alignItems: 'center' }, watermark: { alignItems: 'flex-end', marginRight: -80, flex: 1, minHeight: 240, overflow: 'hidden' }, welcomeCopy: { paddingBottom: 25, gap: 15 }, caption: { fontSize: 8, textAlign: 'center', letterSpacing: 1, color: '#999', marginTop: 12, fontFamily: 'Zono' },
});
