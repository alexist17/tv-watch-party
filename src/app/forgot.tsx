import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackButton } from '../../lib/BackButton';
import { changePassword, CODE_RULE, MIN_PASSWORD, newReset, requestCode, RESEND_SECONDS, type Reset } from '../../lib/passwordReset';
import { colors } from '../../lib/theme';
import { useAction } from '../../lib/useAction';

export default function ForgotScreen() {
  const router = useRouter();
  const { busy, run } = useAction();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [wait, setWait] = useState(0); // secondes avant de pouvoir redemander un code
  const reset = useRef<Reset | null>(null);
  const address = email.trim();

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const send = () => run(async () => {
    await requestCode(address);
    reset.current = newReset();
    setCode('');
    setSent(true);
    setWait(RESEND_SECONDS);
  });

  const save = () => run(async () => {
    reset.current ??= newReset();
    const signedIn = await changePassword(reset.current, address, code, password);
    Alert.alert('Mot de passe changé', signedIn ? 'Tes autres appareils sont déconnectés.' : 'Connecte-toi avec ton nouveau mot de passe.');
    if (!signedIn) router.replace('/login');
  });

  const canSend = !busy && address.includes('@') && wait <= 0;
  const canSave = !busy && CODE_RULE.test(code) && password.length >= MIN_PASSWORD;

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.title}>Mot de passe oublié</Text>
          {!sent ? (
            <>
              <Text style={s.text}>Écris l’adresse de ton compte. Tu recevras un code à 6 chiffres.</Text>
              <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false}
                keyboardType="email-address" autoComplete="email" placeholder="Email" placeholderTextColor={colors.muted}
                accessibilityLabel="Email" />
              <Pressable style={[s.button, !canSend && s.disabled]} accessibilityRole="button" disabled={!canSend} onPress={send}>
                <Text style={s.buttonText}>{wait > 0 ? `Attends ${wait} s` : 'Recevoir un code'}</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={s.text}>
                Si un compte existe pour {address}, un code vient de partir. Regarde aussi dans tes indésirables.
              </Text>
              <TextInput style={s.input} value={code} onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
                placeholder="Code à 6 chiffres" placeholderTextColor={colors.muted} accessibilityLabel="Code à 6 chiffres" />
              <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
                autoComplete="new-password" textContentType="newPassword" placeholder={`Nouveau mot de passe (${MIN_PASSWORD} caractères min.)`}
                placeholderTextColor={colors.muted} accessibilityLabel="Nouveau mot de passe" />
              <Pressable style={[s.button, !canSave && s.disabled]} accessibilityRole="button" disabled={!canSave} onPress={save}>
                <Text style={s.buttonText}>{busy ? 'Un instant…' : 'Changer mon mot de passe'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={!canSend} onPress={send}>
                <Text style={s.link}>{wait > 0 ? `Renvoyer un code dans ${wait} s` : 'Renvoyer un code'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => setSent(false)}>
                <Text style={s.link}>Changer d’adresse</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  fill: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 20, gap: 14 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 16, fontSize: 16 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  link: { color: colors.muted, textAlign: 'center', fontSize: 15, paddingVertical: 8 },
  disabled: { opacity: 0.6 },
});
