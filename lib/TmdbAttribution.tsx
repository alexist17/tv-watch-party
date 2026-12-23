import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

// Mention obligatoire : TMDB demande d'afficher son logo et ce texte.
export function TmdbAttribution() {
  return (
    <View style={s.container}>
      <Image
        source={require('../assets/images/tmdb-logo.svg')}
        style={s.logo}
        contentFit="contain"
        accessibilityLabel="Logo TMDB"
      />
      <Text style={s.text}>
        Cette application utilise TMDB et les API de TMDB, mais n’est ni soutenue, ni certifiée, ni approuvée par TMDB.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  logo: { width: 78, height: 10 },
  text: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 15 },
});
