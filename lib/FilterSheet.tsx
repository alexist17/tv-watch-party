import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  genresFor, LANGUAGE_CHOICES, NO_FILTERS, PERIOD_CHOICES, RATING_CHOICES, SORT_CHOICES, TYPE_CHOICES, withType, type DiscoverFilters,
} from './discoverFilters';
import { FilterRow } from './FilterRow';
import { colors } from './theme';

type Props = { filters: DiscoverFilters; searching: boolean; onApply: (filters: DiscoverFilters) => void; onClose: () => void };

// La feuille « Filtres ». Rien ne change dans l'écran avant « Appliquer ».
export function FilterSheet({ filters, searching, onApply, onClose }: Props) {
  const [draft, setDraft] = useState(filters);
  const genres = genresFor(draft.type);

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={s.outside} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer les filtres" />
        <View style={s.sheet}>
          <ScrollView contentContainerStyle={s.content}>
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
            <FilterRow label="Année" choices={PERIOD_CHOICES} value={draft.period}
              onChange={(period) => setDraft({ ...draft, period: period === draft.period ? null : period })} />
            <Text style={[s.label, s.withNote]}>Note minimale</Text>
            <Text style={s.note}>d’après les spectateurs de TMDB</Text>
            <FilterRow label="Note minimale, d’après les spectateurs de TMDB" choices={RATING_CHOICES} value={draft.minRating}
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
            <Pressable style={s.clear} accessibilityRole="button" onPress={() => setDraft(NO_FILTERS)}>
              <Text style={s.buttonText}>Tout effacer</Text>
            </Pressable>
            <Pressable style={s.apply} accessibilityRole="button" onPress={() => onApply(draft)}>
              <Text style={s.buttonText}>Appliquer</Text>
            </Pressable>
          </View>
        </View>
      </View>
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
  withNote: { marginBottom: 0 },
  note: { color: colors.muted, fontSize: 13, marginBottom: 8 },
  bar: { flexDirection: 'row', gap: 12, padding: 16, paddingBottom: 28, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.card },
  clear: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, alignItems: 'center' },
  apply: { flex: 1, backgroundColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center' },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
