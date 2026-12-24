import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchAccount, saveUsername, USERNAME_RULE, type Account } from '../../lib/account';
import { useAuth } from '../../lib/auth';
import { BackButton } from '../../lib/BackButton';
import { formatDate, today } from '../../lib/episodes';
import { colors } from '../../lib/theme';
import { useAction } from '../../lib/useAction';
import { useFocusLoad } from '../../lib/useFocusLoad';

export default function UsernameScreen() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data } = useFocusLoad(useCallback(async () => (userId ? fetchAccount(userId) : null), [userId]));
  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Mon pseudo</Text>
      {data ? <UsernameForm account={data} /> : <ActivityIndicator color={colors.accent} />}
    </SafeAreaView>
  );
}

function UsernameForm({ account }: { account: Account }) {
  const router = useRouter();
  const { busy, run } = useAction();
  const [name, setName] = useState(account.chosen ? account.username : '');
  const valid = USERNAME_RULE.test(name) && name !== account.username;

  if (account.canChangeAt) {
    return (
      <View style={s.content}>
        <Text style={s.current}>@{account.username}</Text>
        <Text style={s.text}>Tu pourras le changer à partir du {formatDate(today(new Date(account.canChangeAt)))}.</Text>
      </View>
    );
  }

  function confirm() {
    Alert.alert(`Choisir @${name} ?`, 'Tu pourras changer de pseudo dans 30 jours, pas avant.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Confirmer', onPress: () => run(async () => {
        await saveUsername(name);
        router.back();
      }) },
    ]);
  }

  return (
    <View style={s.content}>
      <Text style={s.text}>C’est le nom que les autres voient. Choisis-le bien : tu peux le changer une fois tous les 30 jours.</Text>
      <TextInput style={s.input} value={name} onChangeText={setName} maxLength={20} autoCapitalize="none" autoCorrect={false}
        autoComplete="off" placeholder="Ton pseudo" placeholderTextColor={colors.muted} accessibilityLabel="Ton pseudo" />
      <Text style={s.text}>3 à 20 caractères : lettres sans accent, chiffres, _ et -.</Text>
      <Pressable style={[s.button, (busy || !valid) && s.disabled]} accessibilityRole="button" disabled={busy || !valid} onPress={confirm}>
        <Text style={s.buttonText}>Enregistrer</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 14 },
  content: { paddingHorizontal: 20, gap: 14 },
  current: { color: colors.text, fontSize: 20, fontWeight: '800' },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 16, fontSize: 16 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
