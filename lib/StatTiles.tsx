import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

export type Tile = { label: string; value: string };

// Des chiffres côte à côte, trois par ligne.
export function StatTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <View style={s.row}>
      {tiles.map(({ label, value }) => (
        <View key={label} style={s.tile} accessible accessibilityLabel={`${label} : ${value}`}>
          <Text style={s.value} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
          <Text style={s.label}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  tile: { flexGrow: 1, flexBasis: '30%', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 8, borderWidth: 1, borderColor: colors.border },
  value: { color: colors.text, fontSize: 22, fontWeight: '800' },
  label: { color: colors.muted, fontSize: 13, textAlign: 'center', marginTop: 4 },
});
