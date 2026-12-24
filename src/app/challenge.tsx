import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchNextRound } from '../../lib/arena/api';
import { ArenaProblem } from '../../lib/arena/ArenaProblem';
import { ChallengeSummary } from '../../lib/arena/ChallengeSummary';
import { gameFor } from '../../lib/arena/games';
import { RoundView } from '../../lib/arena/RoundView';
import { BackButton } from '../../lib/BackButton';
import { colors } from '../../lib/theme';

// Joue un défi, quel que soit le jeu : le serveur dit lequel, games.ts donne l'écran.
export default function ChallengeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [step, setStep] = useState<Awaited<ReturnType<typeof fetchNextRound>> | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Demande la manche suivante, ou le score si la partie est finie.
  useEffect(() => {
    let active = true;
    setStep(null);
    setError(null);
    fetchNextRound(id)
      .then((found) => active && setStep(found))
      .catch((e: Error) => active && setError(e));
    return () => {
      active = false;
    };
  }, [id, attempt]);

  const next = () => setAttempt(attempt + 1);
  const game = step ? gameFor(step.format) : undefined;

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      {error ? (
        <ArenaProblem error={error} onRetry={next} />
      ) : !step ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : !game ? (
        <Text style={s.text}>Mets l’app à jour pour jouer à ce défi.</Text>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          {step.status === 'round'
            ? <RoundView key={step.position} game={game} round={step} onNext={next} />
            : <ChallengeSummary game={game} summary={step} />}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  loading: { flex: 1 },
  content: { padding: 20, paddingBottom: 40 },
  text: { color: colors.muted, fontSize: 16, textAlign: 'center', margin: 40 },
});
