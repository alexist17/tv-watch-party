import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchDailyChallenge, type Summary } from '../../../lib/arena/api';
import { gameFor, type Game } from '../../../lib/arena/games';
import { LoadError } from '../../../lib/LoadError';
import { colors } from '../../../lib/theme';

// Démo réservée au développement. Dans l'app publiée, __DEV__ vaut false : ni ce
// code ni ses images n'y sont inclus.
const LaboCard = __DEV__
  ? (require('../../../lib/labo/BlurDemo') as typeof import('../../../lib/labo/BlurDemo')).LaboCard
  : null;

function describe(game: Game, challenge: Summary) {
  if (challenge.finished) {
    return `Ton score : ${challenge.score} points · ${challenge.correct}/${challenge.total} · +${challenge.xp} XP\nReviens demain pour un nouveau défi.`;
  }
  if (challenge.started) {
    return `Partie en cours : ${challenge.answered} sur ${challenge.total}. Le chronomètre continue même si tu quittes.`;
  }
  return `${game.rules(challenge.total, challenge.seconds)} Un seul essai par jour, et le chronomètre ne s’arrête pas si tu quittes.`;
}

export default function Play() {
  const router = useRouter();
  const [challenge, setChallenge] = useState<Awaited<ReturnType<typeof fetchDailyChallenge>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    fetchDailyChallenge().then(setChallenge).catch((e: Error) => setError(e.message));
  }, []);

  // À chaque retour sur l'onglet : la partie a pu avancer, ou le jour changer.
  useFocusEffect(load);

  const game = challenge?.status === 'ok' ? gameFor(challenge.format) : undefined;

  return (
    <SafeAreaView style={s.container} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Jouer</Text>
        <View style={s.card}>
          <Text style={s.cardTitle}>Défi du jour</Text>
          {error ? (
            <LoadError message={error} onRetry={load} />
          ) : !challenge ? (
            <ActivityIndicator color={colors.accent} />
          ) : challenge.status === 'no_challenge' ? (
            <Text style={s.text}>Pas de défi aujourd’hui, reviens demain.</Text>
          ) : !game ? (
            <Text style={s.text}>Mets l’app à jour pour jouer à ce défi.</Text>
          ) : (
            <>
              <Text style={s.game}>{game.name}</Text>
              <Text style={s.text}>{describe(game, challenge)}</Text>
              <Pressable style={[s.button, challenge.finished && s.secondary]} accessibilityRole="button"
                onPress={() => router.push({ pathname: '/challenge', params: { id: challenge.challenge_id } })}>
                <Text style={s.buttonText}>
                  {challenge.finished ? 'Revoir mes réponses' : challenge.started ? 'Continuer' : 'Commencer'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
        {LaboCard ? <LaboCard /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, gap: 12 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  game: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center' },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.accent },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
