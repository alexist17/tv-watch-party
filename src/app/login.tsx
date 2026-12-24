import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { supabase } from '../../lib/supabase';

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email.includes('@') || password.length < 8) {
      Alert.alert('Vérifie tes informations', 'Email valide et mot de passe de 8 caractères minimum.');
      return;
    }
    setBusy(true);
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) Alert.alert('Inscription impossible', error.message);
      else if (!data.session) Alert.alert('Presque fini', 'Confirme ton adresse via l’email que nous venons de t’envoyer, puis connecte-toi.');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) Alert.alert('Connexion impossible', error.message);
    }
    setBusy(false);
  }

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={s.title}>TV Watch Party</Text>
      <Text style={s.subtitle}>{mode === 'signin' ? 'Content de te revoir' : 'Crée ton compte'}</Text>
      <TextInput style={s.input} placeholder="Email" placeholderTextColor="#8b8fa3"
        autoCapitalize="none" keyboardType="email-address" autoComplete="email"
        value={email} onChangeText={setEmail} />
      <TextInput style={s.input} placeholder="Mot de passe (8 caractères min.)" placeholderTextColor="#8b8fa3"
        secureTextEntry autoCapitalize="none" value={password} onChangeText={setPassword} />
      <Pressable style={[s.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
        <Text style={s.buttonText}>{mode === 'signin' ? 'Se connecter' : 'Créer mon compte'}</Text>
      </Pressable>
      {mode === 'signin' && (
        <Pressable accessibilityRole="button" onPress={() => router.push('/forgot')}>
          <Text style={s.link}>Mot de passe oublié ?</Text>
        </Pressable>
      )}
      <Pressable onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
        <Text style={s.link}>{mode === 'signin' ? 'Pas encore de compte ? S’inscrire' : 'Déjà un compte ? Se connecter'}</Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#0f1020' },
  title: { color: '#fff', fontSize: 32, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#b5b8cc', fontSize: 16, textAlign: 'center', marginBottom: 32, marginTop: 6 },
  input: { backgroundColor: '#1b1c33', color: '#fff', borderRadius: 14, padding: 16, marginBottom: 12, fontSize: 16 },
  button: { backgroundColor: '#7c5cff', borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { color: '#b5b8cc', textAlign: 'center', marginTop: 20 },
});