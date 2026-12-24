import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../lib/auth';
import { fetchAccount } from '../../../lib/account';
import { colors } from '../../../lib/theme';
import { formatAverage } from '../../../lib/episodes';
import { fetchMyStats } from '../../../lib/library';
import { LoadError } from '../../../lib/LoadError';
import { FavoritesRow } from '../../../lib/PeopleRow';
import { StatTiles } from '../../../lib/StatTiles';
import { useFocusLoad } from '../../../lib/useFocusLoad';
import { TmdbAttribution } from '../../../lib/TmdbAttribution';

export default function Profile() {
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data: account } = useFocusLoad(useCallback(async () => (userId ? fetchAccount(userId) : null), [userId]));

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={s.content}>
      <Text style={s.title}>Profil</Text>
      <View style={s.card}>
        <Text style={s.name}>@{account?.username ?? ''}</Text>
        <Text style={s.text}>{session?.user.email}</Text>
      </View>
      {account?.ready && !account.chosen ? (
        <Pressable style={[s.button, s.main]} accessibilityRole="button" onPress={() => router.push('/username')}>
          <Text style={s.buttonText}>Choisir mon pseudo</Text>
        </Pressable>
      ) : null}
      {session ? <MyStats userId={session.user.id} /> : null}
      {session ? <FavoritesRow userId={session.user.id} /> : null}
      <Pressable style={[s.button, s.main]} accessibilityRole="button" onPress={() => router.push('/my-list')}>
        <Text style={s.buttonText}>Ma liste</Text>
      </Pressable>
      <Pressable style={[s.button, s.main]} accessibilityRole="button" onPress={() => router.push('/history')}>
        <Text style={s.buttonText}>Mon historique</Text>
      </Pressable>
      <Pressable style={[s.button, s.main]} accessibilityRole="button" onPress={() => router.push('/badges')}>
        <Text style={s.buttonText}>Succès</Text>
      </Pressable>
      <Pressable style={[s.button, s.spaced]} accessibilityRole="button" onPress={() => router.push('/blocked')}>
        <Text style={s.buttonText}>Personnes bloquées</Text>
      </Pressable>
      {account?.ready ? (
        <Pressable style={[s.button, s.spaced]} accessibilityRole="button" onPress={() => router.push('/account')}>
          <Text style={s.buttonText}>Mon compte</Text>
        </Pressable>
      ) : null}
      <Pressable style={s.button} onPress={() => supabase.auth.signOut()}>
        <Text style={s.buttonText}>Se déconnecter</Text>
      </Pressable>
      <View style={s.credits}>
        <Text style={s.text}>À propos</Text>
        <TmdbAttribution />
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function MyStats({ userId }: { userId: string }) {
  const { data, error, reload } = useFocusLoad(useCallback(() => fetchMyStats(userId), [userId]));
  if (!data) return error ? <LoadError message={error} onRetry={reload} /> : <ActivityIndicator style={s.spaced} color={colors.accent} />;
  return (
    <>
      <Text style={s.heading}>Mes stats</Text>
      <StatTiles tiles={[
        { label: 'Films vus', value: String(data.films) },
        { label: 'Épisodes vus', value: String(data.episodes) },
        { label: 'Séries terminées', value: String(data.series) },
        { label: 'Ma note moyenne', value: data.average === null ? '–' : formatAverage(data.average) },
        { label: 'Jours d’affilée', value: String(data.streak) },
        { label: `Niveau ${data.level}`, value: `${data.xp} XP` },
      ]} />
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, padding: 20 },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6, marginBottom: 12 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  name: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 4 },
  text: { color: colors.muted, fontSize: 15 },
  button: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  main: { borderColor: colors.accent, marginBottom: 14 },
  spaced: { marginBottom: 14 },
  credits: { marginTop: 'auto', paddingTop: 20 },
  buttonText: { color: colors.text, fontWeight: '700' },
});