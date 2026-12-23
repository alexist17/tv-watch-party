import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

type Props = {
  searches: string[];
  onPick: (text: string) => void;
  onRemove: (text: string) => void;
  onClear: () => void;
};

export function RecentSearchList({ searches, onPick, onRemove, onClear }: Props) {
  return (
    <ScrollView style={s.list} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={s.header}>
        <Text style={s.title}>Recherches récentes</Text>
        <Pressable accessibilityRole="button" onPress={onClear} hitSlop={12}>
          <Text style={s.clear}>Tout effacer</Text>
        </Pressable>
      </View>
      {searches.map((text) => (
        <View key={text} style={s.row}>
          <Pressable style={s.search} accessibilityRole="button" accessibilityLabel={`Rechercher ${text}`}
            onPress={() => onPick(text)}>
            <Ionicons name="time-outline" size={20} color={colors.muted} />
            <Text style={s.text} numberOfLines={1}>{text}</Text>
          </Pressable>
          <Pressable style={s.remove} accessibilityRole="button" accessibilityLabel={`Supprimer ${text} de l’historique`}
            onPress={() => onRemove(text)}>
            <Ionicons name="close" size={20} color={colors.muted} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  list: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 4 },
  title: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  clear: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  text: { flex: 1, color: colors.text, fontSize: 16 },
  remove: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
});
