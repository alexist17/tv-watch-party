import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchCast, fetchFavorites, photoUrl, type Person } from './people';
import { colors } from './theme';
import { useFocusLoad } from './useFocusLoad';

// Le cadrage des photos dans les bulles, à régler ici. TMDB donne des portraits avec le
// visage vers le haut : on aligne donc la photo en haut, un peu plus petite que la bulle.
//   zoom : 1 = la photo prend toute la largeur ; plus petit = zoom arrière
//   top  : l'espace au-dessus de la photo, en part de la bulle (0 = collée en haut)
const FACE = { zoom: 0.9, top: 0.04 };

// « Robert Downey Jr. » devient « RD »
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((word) => word.slice(0, 1)).join('').toUpperCase();

export function PersonPhoto({ person, size }: { person: Person; size: number }) {
  const url = photoUrl(person.profile_path);
  return (
    <View style={[s.photo, { width: size, height: size, borderRadius: size / 2 }]}>
      {url ? (
        <>
          {/* La même photo, floue, remplit les bords laissés par le zoom arrière. */}
          <Image source={url} style={s.back} contentFit="cover" contentPosition="top" blurRadius={12} recyclingKey={person.id} />
          <Image source={url} contentFit="cover" contentPosition="top" recyclingKey={person.id} transition={200}
            style={{ position: 'absolute', top: size * FACE.top, width: size * FACE.zoom, height: size * FACE.zoom * 1.5 }} />
        </>
      ) : (
        <Text style={[s.initial, { fontSize: size / 3 }]} allowFontScaling={false}>{initials(person.name)}</Text>
      )}
    </View>
  );
}

// Une rangée de personnes. Rien ne s'affiche si elle est vide ou si elle ne se
// charge pas : le reste de l'écran marche sans elle.
function PeopleRow({ heading, load }: { heading: string; load: () => Promise<Person[]> }) {
  const router = useRouter();
  const { data } = useFocusLoad(load);
  if (!data?.length) return null;
  return (
    <View>
      <Text style={s.heading} accessibilityRole="header">{heading}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.scroll} contentContainerStyle={s.content}>
        {data.map((person) => (
          <Pressable key={person.id} style={s.item} accessibilityRole="button"
            onPress={() => router.push({ pathname: '/person/[id]', params: { id: person.id } })}>
            <PersonPhoto person={person} size={72} />
            <Text style={s.name} numberOfLines={2}>{person.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function CastRow({ titleId }: { titleId: string }) {
  return <PeopleRow heading="Distribution" load={useCallback(() => fetchCast(titleId), [titleId])} />;
}

export function FavoritesRow({ userId }: { userId: string }) {
  return <PeopleRow heading="Mes acteurs préférés" load={useCallback(() => fetchFavorites(userId), [userId])} />;
}

const s = StyleSheet.create({
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6, marginBottom: 12 },
  scroll: { marginHorizontal: -20, marginBottom: 14 },
  content: { gap: 14, paddingHorizontal: 20 },
  item: { width: 80, alignItems: 'center' },
  photo: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  back: { position: 'absolute', top: '-10%', left: '-10%', width: '120%', height: '120%' },
  initial: { color: colors.muted, fontWeight: '800' },
  name: { color: colors.text, fontSize: 13, textAlign: 'center', marginTop: 6 },
});
