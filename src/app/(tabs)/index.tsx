import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../lib/auth';
import { HomeSummarySection } from '../../../lib/HomeSummarySection';
import { ResumeSection } from '../../../lib/ResumeSection';
import { supabase } from '../../../lib/supabase';
import { colors } from '../../../lib/theme';

type Checkin = { xp: number; level: number; streak: number; already_checked_in: boolean };

export default function Home() {
  const { session } = useAuth();
  const [data, setData] = useState<Checkin | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('checkin').then(({ data, error }) => {
      if (error) setError(error.message);
      else setData(data as Checkin);
    });
  }, []);

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={s.content}>
      <Text style={s.title}>Accueil</Text>
      <View style={s.card}>
        {error ? (
          <Text style={s.text}>Erreur : {error}</Text>
        ) : !data ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <>
            <Text style={s.streak}>🔥 {data.streak} jour{data.streak > 1 ? 's' : ''} d’affilée</Text>
            <Text style={s.text}>Niveau {data.level} · {data.xp} XP</Text>
            {!data.already_checked_in && <Text style={s.bonus}>+5 XP pour ta visite du jour</Text>}
          </>
        )}
      </View>
      {session ? <ResumeSection userId={session.user.id} /> : null}
      {session ? <HomeSummarySection userId={session.user.id} /> : null}
      <View style={s.card}>
        <Text style={s.text}>Le fil d’activité de tes amis apparaîtra ici dès que tu auras des amis et des publications.</Text>
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  streak: { color: colors.text, fontSize: 22, fontWeight: '800', marginBottom: 6 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  bonus: { color: colors.accent, fontSize: 14, fontWeight: '700', marginTop: 8 },
});