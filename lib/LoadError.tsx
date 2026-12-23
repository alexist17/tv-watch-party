import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={s.container}>
      <Text style={s.text}>{message}</Text>
      <Pressable style={s.button} accessibilityRole="button" onPress={onRetry}>
        <Text style={s.buttonText}>Réessayer</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 16 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  button: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 20 },
  buttonText: { color: colors.text, fontWeight: '700' },
});
