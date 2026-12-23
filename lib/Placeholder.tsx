import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from './theme';

export function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <SafeAreaView style={s.container}>
      <Text style={s.title}>{title}</Text>
      <View style={s.card}>
        <Text style={s.text}>{text}</Text>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: 20 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
});