import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import { colors } from '../../../lib/theme';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';

export default function Profile() {
  const router = useRouter();
  const { session } = useAuth();
  const [username, setUsername] = useState<string>('');

  useEffect(() => {
    if (!session) return;
    supabase.from('profiles').select('username').eq('id', session.user.id).single()
      .then(({ data }) => setUsername(data?.username ?? ''));
  }, [session]);

  return (
    <SafeAreaView style={s.container}>
      <Text style={s.title}>Profil</Text>
      <View style={s.card}>
        <Text style={s.name}>@{username}</Text>
        <Text style={s.text}>{session?.user.email}</Text>
      </View>
      <Pressable style={[s.button, s.spaced]} accessibilityRole="button" onPress={() => router.push('/blocked')}>
        <Text style={s.buttonText}>Personnes bloquées</Text>
      </Pressable>
      <Pressable style={s.button} onPress={() => supabase.auth.signOut()}>
        <Text style={s.buttonText}>Se déconnecter</Text>
      </Pressable>
      <View style={s.credits}>
        <Text style={s.text}>À propos</Text>
        <TmdbAttribution />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  name: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 4 },
  text: { color: colors.muted, fontSize: 15 },
  button: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  spaced: { marginBottom: 14 },
  credits: { marginTop: 'auto' },
  buttonText: { color: colors.text, fontWeight: '700' },
});