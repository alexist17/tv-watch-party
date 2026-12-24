import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteAccount } from '../../lib/account';
import { useAuth } from '../../lib/auth';
import { BackButton } from '../../lib/BackButton';
import { colors } from '../../lib/theme';
import { useAction } from '../../lib/useAction';

export default function AccountScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { busy, run } = useAction();
  const [password, setPassword] = useState('');
  const [open, setOpen] = useState(false);
  const userId = session?.user.id;

  function confirm() {
    if (!userId) return;
    Alert.alert('Supprimer ton compte ?', 'C’est définitif : personne ne pourra le récupérer, même nous.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer pour toujours', style: 'destructive', onPress: () => run(async () => {
        await deleteAccount(userId, password);
        Alert.alert('Compte supprimé', 'Ton compte et tes données sont effacés.');
      }) },
    ]);
  }

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.title}>Mon compte</Text>
        <Pressable style={s.button} accessibilityRole="button" onPress={() => router.push('/username')}>
          <Text style={s.buttonText}>Mon pseudo</Text>
        </Pressable>
        {!open ? (
          <Pressable style={s.button} accessibilityRole="button" onPress={() => setOpen(true)}>
            <Text style={s.danger}>Supprimer mon compte</Text>
          </Pressable>
        ) : (
          <>
            <Text style={s.heading} accessibilityRole="header">Supprimer mon compte</Text>
            <Text style={s.text}>
              Seront effacés : ta liste, tes notes, ton historique, tes commentaires, tes XP, tes badges, tes parties et tes
              amis. Les réponses des autres sous tes commentaires partiront aussi.
            </Text>
            <Text style={s.text}>Des sauvegardes techniques peuvent garder une copie pendant un temps limité.</Text>
            <Text style={s.text}>Pour confirmer que c’est bien toi, écris ton mot de passe.</Text>
            <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
              autoComplete="current-password" placeholder="Ton mot de passe" placeholderTextColor={colors.muted}
              accessibilityLabel="Ton mot de passe" />
            <Pressable style={[s.button, s.delete, (busy || !password) && s.disabled]} accessibilityRole="button"
              disabled={busy || !password} onPress={confirm}>
              <Text style={s.buttonText}>{busy ? 'Suppression…' : 'Supprimer mon compte'}</Text>
            </Pressable>
            <Pressable style={s.button} accessibilityRole="button" disabled={busy}
              onPress={() => { setPassword(''); setOpen(false); }}>
              <Text style={s.buttonText}>Annuler</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 20, paddingBottom: 20, gap: 14 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  heading: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 6 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 16, fontSize: 16 },
  button: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  danger: { color: colors.bad, fontSize: 15, fontWeight: '700' },
  delete: { borderColor: colors.bad },
  disabled: { opacity: 0.6 },
});
