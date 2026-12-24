import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  genresFor, LANGUAGE_CHOICES, NO_FILTERS, RATING_CHOICES, SORT_CHOICES, TYPE_CHOICES, withType, type DiscoverFilters,
} from './discoverFilters';
import { FilterRow } from './FilterRow';
import { colors } from './theme';

type Props = { filters: DiscoverFilters; searching: boolean; onApply: (filters: DiscoverFilters) => void; onClose: () => void };

const MIN_YEAR = 1900;

// La feuille « Filtres ». Rien ne change dans l'écran avant « Appliquer ».
export function FilterSheet({ filters, searching, onApply, onClose }: Props) {
  const [draft, setDraft] = useState(filters);
  const [year, setYear] = useState(filters.year ? String(filters.year) : '');
  const maxYear = new Date().getFullYear() + 5;
  const genres = genresFor(draft.type);

  function apply() {
    const number = Number(year);
    if (year && (number < MIN_YEAR || number > maxYear)) {
      Alert.alert('Année incorrecte', `Écris une année entre ${MIN_YEAR} et ${maxYear}.`);
      return;
    }
    onApply({ ...draft, year: year ? number : null });
  }

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <Pressable style={s.outside} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer les filtres" />
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={s.title} accessibilityRole="header">Filtres</Text>
            <Text style={s.label}>Type</Text>
            <FilterRow label="Type" choices={TYPE_CHOICES} value={draft.type} onChange={(type) => setDraft(withType(draft, type))} />
            {genres.length > 0 ? (
              <>
                <Text style={s.label}>Genre</Text>
                <FilterRow label="Genre" choices={genres} value={draft.genre}
                  onChange={(genre) => setDraft({ ...draft, genre: genre === draft.genre ? null : genre })} />
              </>
            ) : null}
            <Text style={s.label}>Année</Text>
            <TextInput style={s.input} value={year} onChangeText={(text) => setYear(text.replace(/\D/g, ''))}
              keyboardType="number-pad" maxLength={4} placeholder="Par exemple 2019" placeholderTextColor={colors.muted}
              accessibilityLabel="Année de sortie" />
            <Text style={s.label}>Note TMDB minimale</Text>
            <FilterRow label="Note TMDB minimale" choices={RATING_CHOICES} value={draft.minRating}
              onChange={(minRating) => setDraft({ ...draft, minRating: minRating === draft.minRating ? null : minRating })} />
            <Text style={s.label}>Langue d’origine</Text>
            <FilterRow label="Langue d’origine" choices={LANGUAGE_CHOICES} value={draft.language}
              onChange={(language) => setDraft({ ...draft, language: language === draft.language ? null : language })} />
            <Text style={s.label}>Tri</Text>
            {searching ? (
              <Text style={s.info}>Le tri ne s’applique pas à une recherche : les résultats les plus proches viennent en premier.</Text>
            ) : (
              <FilterRow label="Tri" choices={SORT_CHOICES} value={draft.sort} onChange={(sort) => setDraft({ ...draft, sort })} />
            )}
          </ScrollView>
          <View style={s.bar}>
            <Pressable style={s.clear} accessibilityRole="button" onPress={() => { setDraft(NO_FILTERS); setYear(''); }}>
              <Text style={s.buttonText}>Tout effacer</Text>
            </Pressable>
            <Pressable style={s.apply} accessibilityRole="button" onPress={apply}>
              <Text style={s.buttonText}>Appliquer</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  outside: { flex: 1 },
  sheet: { maxHeight: '85%', backgroundColor: colors.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  content: { padding: 20 },
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  info: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 14, padding: 12, fontSize: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
  bar: { flexDirection: 'row', gap: 12, padding: 16, paddingBottom: 28, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  clear: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  apply: { flex: 1, backgroundColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center' },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
