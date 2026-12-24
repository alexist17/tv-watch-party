import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEDIA_LABELS, yearOf, type PosterSize, type Title } from './catalog';
import { Poster } from './Poster';
import { colors } from './theme';

type Props = {
  title: Title;
  info?: string; // remplace le type et l'année
  infoLines?: number;
  size?: PosterSize;
  label?: string; // le texte lu par le lecteur d'écran
  checked?: boolean; // si présent, la carte devient une case à cocher
  onPress: () => void;
};

// L'affiche d'un titre avec son nom dessous.
export function TitleCard({ title, info, infoLines = 1, size = 'w342', label, checked, onPress }: Props) {
  const choosing = checked !== undefined;
  return (
    <Pressable style={checked === false && s.off} accessibilityRole={choosing ? 'checkbox' : 'button'}
      accessibilityState={choosing ? { checked } : undefined} accessibilityLabel={label ?? (choosing ? title.title : undefined)}
      onPress={onPress}>
      <Poster title={title} size={size} />
      {choosing ? (
        <View style={s.mark}>
          <Ionicons name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={checked ? colors.accent : colors.text} />
        </View>
      ) : null}
      <Text style={s.title} numberOfLines={2}>{title.title}</Text>
      <Text style={s.info} numberOfLines={infoLines}>
        {info ?? [MEDIA_LABELS[title.media_type], yearOf(title)].filter(Boolean).join(' · ')}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  off: { opacity: 0.5 },
  mark: { position: 'absolute', top: 6, right: 6, borderRadius: 14, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  info: { color: colors.muted, fontSize: 12, marginTop: 2 },
});
