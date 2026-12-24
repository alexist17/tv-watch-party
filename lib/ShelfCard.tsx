import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Title } from './catalog';
import { INK, Medal, MEDAL_COUNT, MEDAL_OVERHANG } from './Medal';
import { colors } from './theme';
import { TitleCard } from './TitleCard';
import type { WatchlistButton } from './useWatchlistButton';

type Props = {
  title: Title;
  rank?: number;
  info?: string; // remplace le type et l'année
  watchlist: WatchlistButton | null;
  onPress: () => void;
};

const WHY = {
  liked: (name: string) => `Parce que tu as aimé ${name}`,
  actor: (name: string) => `Avec ${name}, dans tes acteurs préférés`,
  seen: (name: string) => `Parce que tu as vu ${name}`,
};

// Une affiche de Découvrir ou d'une filmographie : le rang en haut à gauche, le « + » en haut à droite.
export function ShelfCard({ title, rank, info, watchlist, onPress }: Props) {
  const mine = watchlist?.has(title.id);
  const why = title.because && WHY[title.reason ?? 'liked'](title.because);
  const medal = rank !== undefined && rank <= MEDAL_COUNT;
  return (
    <View>
      <TitleCard title={title} size="w185" info={why ?? info} infoLines={why ? 3 : 1} onPress={onPress}
        label={rank ? `n° ${rank} des tendances, ${title.title}` : why ? `${title.title}. ${why}` : undefined} />
      {rank ? (
        <View style={medal ? s.medal : s.rank} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {medal ? <Medal rank={rank} /> : (
            <View style={s.place}><Text style={s.number} allowFontScaling={false}>{rank}</Text></View>
          )}
        </View>
      ) : null}
      {watchlist ? (
        <Pressable style={s.touch} disabled={mine} onPress={() => watchlist.add(title.id)}
          accessibilityRole="button" accessibilityState={{ disabled: mine }}
          accessibilityLabel={mine ? `${title.title} est dans ta liste` : `Ajouter ${title.title} à ma liste`}>
          <View style={[s.add, mine && s.added]}>
            <Ionicons name={mine ? 'checkmark' : 'add'} size={18} color={colors.text} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  rank: { position: 'absolute', top: 5, left: 5 },
  medal: { position: 'absolute', top: -MEDAL_OVERHANG.top, left: -MEDAL_OVERHANG.left },
  place: { minWidth: 28, height: 28, borderRadius: 8, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: INK, borderWidth: 1, borderColor: '#ffffff' },
  number: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  // Le doigt a une zone de 44 points, plus grande que le rond visible.
  touch: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'flex-end', padding: 6 },
  add: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: INK, borderWidth: 1, borderColor: '#ffffff' },
  added: { backgroundColor: colors.accent, borderColor: colors.accent },
});
