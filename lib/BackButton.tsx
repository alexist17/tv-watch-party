import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from './theme';

export function BackButton() {
  const router = useRouter();
  return (
    <Pressable style={s.back} accessibilityRole="button" hitSlop={10}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))}>
      <Ionicons name="chevron-back" size={22} color={colors.text} />
      <Text style={s.text}>Retour</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10 },
  text: { color: colors.text, fontSize: 16 },
});
