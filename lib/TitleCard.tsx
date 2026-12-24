import { Pressable, StyleSheet, Text } from 'react-native';
import { MEDIA_LABELS, yearOf, type Title } from './catalog';
import { Poster } from './Poster';
import { colors } from './theme';

// L'affiche d'un titre avec son nom dessous. "info" remplace le type et l'année.
export function TitleCard({ title, info, onPress }: { title: Title; info?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Poster title={title} size="w342" />
      <Text style={s.title} numberOfLines={2}>{title.title}</Text>
      <Text style={s.info} numberOfLines={1}>
        {info ?? [MEDIA_LABELS[title.media_type], yearOf(title)].filter(Boolean).join(' · ')}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  title: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  info: { color: colors.muted, fontSize: 12, marginTop: 2 },
});
