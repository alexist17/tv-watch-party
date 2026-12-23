import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../lib/auth';
import { BackButton } from '../../lib/BackButton';
import { fetchBlockedUsers, unblockUser } from '../../lib/comments';
import { LoadError } from '../../lib/LoadError';
import { colors } from '../../lib/theme';

export default function BlockedUsers() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [users, setUsers] = useState<{ user_id: string; username: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setError(null);
    fetchBlockedUsers()
      .then((found) => active && setUsers(found))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [userId, attempt]);

  async function unblock(blockedId: string) {
    if (!userId) return;
    try {
      await unblockUser(userId, blockedId);
      setUsers((current) => (current ?? []).filter((user) => user.user_id !== blockedId));
    } catch (e) {
      Alert.alert('Oups', (e as Error).message);
    }
  }

  return (
    <SafeAreaView style={s.container}>
      <BackButton />
      <Text style={s.title}>Personnes bloquées</Text>
      {error ? (
        <LoadError message={error} onRetry={() => setAttempt(attempt + 1)} />
      ) : !users ? (
        <ActivityIndicator color={colors.accent} />
      ) : (
        <FlatList data={users} keyExtractor={(item) => item.user_id} contentContainerStyle={s.list}
          ListEmptyComponent={<Text style={s.text}>Vous n’avez bloqué personne.</Text>}
          renderItem={({ item }) => (
            <View style={s.row}>
              <Text style={s.name}>@{item.username}</Text>
              <Pressable onPress={() => unblock(item.user_id)} hitSlop={10} accessibilityRole="button"
                accessibilityLabel={`Débloquer ${item.username}`}>
                <Text style={s.action}>Débloquer</Text>
              </Pressable>
            </View>
          )} />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', paddingHorizontal: 20, marginBottom: 14 },
  list: { paddingHorizontal: 20 },
  text: { color: colors.muted, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 10 },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  action: { color: colors.muted, fontSize: 15, textDecorationLine: 'underline' },
});
