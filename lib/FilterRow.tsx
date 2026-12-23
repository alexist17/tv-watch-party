import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import type { Choice } from './discoverFilters';
import { colors } from './theme';

type Props<T> = {
  label: string;
  choices: Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
};

// Une ligne de choix qui défile de gauche à droite.
export function FilterRow<T extends string>({ label, choices, value, onChange }: Props<T>) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={s.row} contentContainerStyle={s.content} accessibilityLabel={label}>
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable key={choice.value} style={[s.chip, selected && s.selected]} accessibilityRole="button"
            accessibilityState={{ selected }} hitSlop={{ top: 4, bottom: 4 }} onPress={() => onChange(choice.value)}>
            <Text style={[s.text, selected && s.selectedText]}>{choice.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  // Les lignes vont jusqu'aux bords de l'écran malgré la marge de la page.
  row: { flexGrow: 0, marginHorizontal: -20, marginBottom: 8 },
  content: { gap: 8, paddingHorizontal: 20 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  text: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  selectedText: { color: colors.text },
});
