import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Title } from './catalog';
import { colors } from './theme';
import { TitleCard } from './TitleCard';
import type { WatchlistButton } from './useWatchlistButton';

// Or, argent, bronze. Le chiffre est toujours écrit, en foncé sur clair avec un
// bord foncé : lisible sur un thème sombre comme sur un thème clair.
const MEDALS = ['#f5c542', '#cfd6e0', '#dd9a66'];
const INK = '#14152a';

type Props = { title: Title; rank?: number; watchlist: WatchlistButton | null; onPress: () => void };

// Une affiche de Découvrir : le rang en haut à gauche, le « + » en haut à droite.
export function ShelfCard({ title, rank, watchlist, onPress }: Props) {
  const mine = watchlist?.has(title.id);
  return (
    <View>
      <TitleCard title={title} size="w185" label={rank ? `n° ${rank} des tendances, ${title.title}` : undefined} onPress={onPress} />
      {rank ? (
        <View style={[s.rank, rank <= MEDALS.length && [s.medal, { backgroundColor: MEDALS[rank - 1] }]]}
          pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={[s.number, rank <= MEDALS.length && s.medalNumber]} allowFontScaling={false}>{rank}</Text>
        </View>
      ) : null}
      {watchlist ? (
        <Pressable style={[s.add, mine && s.added]} hitSlop={8} disabled={mine} onPress={() => watchlist.add(title.id)}
          accessibilityRole="button" accessibilityState={{ disabled: mine }}
          accessibilityLabel={mine ? `${title.title} est dans ta liste` : `Ajouter ${title.title} à ma watchlist`}>
          <Ionicons name={mine ? 'checkmark' : 'add'} size={20} color={colors.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  rank: { position: 'absolute', top: 6, left: 6, minWidth: 28, height: 28, borderRadius: 8, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: INK, borderWidth: 1, borderColor: '#ffffff' },
  number: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  medal: { width: 36, height: 36, borderRadius: 18, paddingHorizontal: 0, borderWidth: 2, borderColor: INK },
  medalNumber: { color: INK, fontSize: 18 },
  add: { position: 'absolute', top: 6, right: 6, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: INK, borderWidth: 1, borderColor: '#ffffff' },
  added: { backgroundColor: colors.accent, borderColor: colors.accent },
});
