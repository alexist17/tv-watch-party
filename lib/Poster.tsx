import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { posterUrl, type PosterSize, type Title } from './catalog';
import { colors } from './theme';

// L'affiche d'un titre, ou son nom s'il n'a pas d'affiche.
export function Poster({ title, size }: { title: Title; size: PosterSize }) {
  const url = posterUrl(title.poster_path, size);
  return (
    <View style={s.frame}>
      {url ? (
        <Image source={url} style={s.image} contentFit="cover" recyclingKey={title.id} transition={200}
          accessibilityLabel={`Affiche de ${title.title}`} />
      ) : (
        <Text style={s.fallback} numberOfLines={4}>{title.title}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  frame: {
    width: '100%', aspectRatio: 2 / 3, borderRadius: 12, overflow: 'hidden', justifyContent: 'center',
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
  },
  image: { width: '100%', height: '100%' },
  fallback: { color: colors.muted, textAlign: 'center', padding: 8, fontSize: 13 },
});
