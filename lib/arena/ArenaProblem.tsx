import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LoadError } from '../LoadError';
import { colors } from '../theme';
import { ArenaError } from './api';

// Un problème pendant un défi. Réessayer n'a de sens que si cela peut marcher :
// pour un défi terminé ou inconnu, on propose plutôt de revenir à Jouer.
export function ArenaProblem({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const router = useRouter();
  const isGone = error instanceof ArenaError && (error.status === 'not_available' || error.status === 'not_served');
  if (!isGone) return <LoadError message={error.message} onRetry={onRetry} />;
  return (
    <View style={s.container}>
      <Text style={s.text}>{error.message}</Text>
      <Pressable style={s.button} accessibilityRole="button" onPress={() => router.dismissTo('/play')}>
        <Text style={s.buttonText}>Retour à Jouer</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 16 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  button: { backgroundColor: colors.accent, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 24 },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
