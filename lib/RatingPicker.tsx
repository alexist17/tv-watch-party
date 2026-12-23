import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

const RATINGS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Props = {
  label: string; // Texte affiché tant qu'il n'y a pas de note
  hint: string;
  value: number | null;
  disabled: boolean;
  onChange: (value: number | null) => void; // null = note effacée
};

export function RatingPicker({ label, hint, value, disabled, onChange }: Props) {
  return (
    <View style={s.card}>
      <Text style={s.title}>{value ? `Votre note : ${value}/10` : label}</Text>
      <View style={s.ratings}>
        {RATINGS.map((rating) => {
          const selected = rating === value;
          return (
            <Pressable key={rating} disabled={disabled} onPress={() => onChange(selected ? null : rating)}
              style={[s.rating, selected && s.selected, disabled && s.disabled]}
              accessibilityRole="button" accessibilityState={{ selected, disabled }}
              accessibilityLabel={`Noter ${rating} sur 10`}>
              <Text style={s.ratingText}>{rating}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.hint}>{value ? 'Touchez à nouveau votre note pour l’effacer.' : hint}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  ratings: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rating: { flexBasis: '17%', flexGrow: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center', backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  disabled: { opacity: 0.6 },
  ratingText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 13, marginTop: 12 },
});
