import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { REPORT_REASONS, reportComment, type ReportReason } from './comments';
import { colors } from './theme';

type Props = { userId: string; commentId: string; onClose: () => void };

export function ReportModal({ userId, commentId, onClose }: Props) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = reason !== null && (reason !== 'other' || details.trim().length > 0);

  async function send() {
    if (!reason) return;
    setBusy(true);
    try {
      await reportComment(userId, commentId, reason, details);
      onClose();
      Alert.alert('Merci', 'Votre signalement a été envoyé à la modération.');
    } catch (e) {
      setBusy(false);
      Alert.alert('Oups', (e as Error).message);
    }
  }

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <ScrollView style={s.sheet} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Text style={s.title}>Pourquoi signaler ce commentaire ?</Text>
          {REPORT_REASONS.map((item) => {
            const selected = item.reason === reason;
            return (
              <Pressable key={item.reason} style={s.reason} onPress={() => setReason(item.reason)}
                accessibilityRole="radio" accessibilityState={{ checked: selected }}>
                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22}
                  color={selected ? colors.accent : colors.muted} />
                <Text style={s.reasonText}>{item.label}</Text>
              </Pressable>
            );
          })}
          <TextInput style={s.input} value={details} onChangeText={setDetails} multiline maxLength={1000}
            placeholder={reason === 'other' ? 'Précisez (obligatoire)' : 'Précisez si vous le souhaitez'}
            placeholderTextColor={colors.muted} accessibilityLabel="Précisions" />
          <Pressable style={[s.send, (!ready || busy) && s.disabled]} disabled={!ready || busy} onPress={send}
            accessibilityRole="button">
            <Text style={s.sendText}>Envoyer le signalement</Text>
          </Pressable>
          <Pressable style={s.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={s.cancelText}>Annuler</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0, 0, 0, 0.7)' },
  sheet: { flexGrow: 0, backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border },
  content: { padding: 20 },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 8 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  reasonText: { flex: 1, color: colors.text, fontSize: 15 },
  input: { backgroundColor: colors.bg, color: colors.text, borderRadius: 12, padding: 12, fontSize: 15, minHeight: 70, textAlignVertical: 'top', marginTop: 8 },
  send: { backgroundColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center', marginTop: 16 },
  sendText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  cancel: { padding: 14, alignItems: 'center' },
  cancelText: { color: colors.muted, fontSize: 15 },
});
