import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  fetchSeasons, fetchSeriesStats, fetchWatchedBySeason, formatAverage, type Season, type SeriesStats,
} from './episodes';
import { LoadError } from './LoadError';
import { percentOf, ProgressBar } from './ProgressBar';
import { colors } from './theme';

// Les notes et la liste des saisons, affichées sur la fiche d'une série.
// onFocus : la fiche en profite pour rafraîchir le statut de la série.
export function SeriesSeasons({ titleId, onFocus }: { titleId: string; onFocus: () => void }) {
  const router = useRouter();
  const [seasons, setSeasons] = useState<Season[] | null>(null);
  const [stats, setStats] = useState<SeriesStats | null>(null);
  const [watched, setWatched] = useState<Map<number, number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    fetchSeasons(titleId)
      .then((found) => active && setSeasons(found))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [titleId, attempt]);

  // Les notes ont pu changer pendant qu'on était sur un épisode.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      fetchSeriesStats(titleId)
        .then((found) => active && setStats(found))
        .catch(() => {}); // sans les moyennes, la liste des saisons reste utilisable
      fetchWatchedBySeason(titleId)
        .then((found) => active && setWatched(found))
        .catch(() => {});
      onFocus();
      return () => {
        active = false;
      };
    }, [titleId, onFocus]),
  );

  const seen = (season: Season) => Math.min(watched?.get(season.season_number) ?? 0, season.episode_count);
  // Les épisodes spéciaux (saison 0) ne comptent pas dans l'avancée.
  const regular = (seasons ?? []).filter((season) => season.season_number > 0);
  const total = regular.reduce((sum, season) => sum + season.episode_count, 0);
  const done = regular.reduce((sum, season) => sum + seen(season), 0);
  const percent = percentOf(done, total);

  return (
    <>
      {watched && total > 0 ? (
        <View style={s.card}>
          <View style={s.progressHeader}>
            <Text style={s.progressTitle}>Votre progression</Text>
            <Text style={s.percent}>{percent} %</Text>
          </View>
          <ProgressBar percent={percent} label="Votre progression dans la série" />
          <Text style={s.progressText}>
            {done >= total ? 'Vous êtes à jour, bravo ! 🎉' : `${done} épisode${done > 1 ? 's' : ''} vu${done > 1 ? 's' : ''} sur ${total}`}
          </Text>
        </View>
      ) : null}

      <View style={s.averages}>
        <View style={s.average}>
          <Text style={s.averageValue}>{stats?.my_average != null ? formatAverage(stats.my_average) : '–'}</Text>
          <Text style={s.info}>Votre moyenne</Text>
        </View>
        <View style={s.average}>
          <Text style={s.averageValue}>{stats?.average != null ? formatAverage(stats.average) : '–'}</Text>
          <Text style={s.info}>Communauté</Text>
        </View>
      </View>

      <View style={s.card}>
        <Text style={s.title}>Saisons</Text>
        {error ? (
          <LoadError message={error} onRetry={() => setAttempt(attempt + 1)} />
        ) : !seasons ? (
          <ActivityIndicator color={colors.accent} />
        ) : seasons.length === 0 ? (
          <Text style={s.info}>Aucun épisode disponible pour le moment.</Text>
        ) : (
          seasons.map((season) => (
            <Pressable key={season.season_number} style={s.season} accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: '/season/[titleId]/[season]',
                  params: { titleId, season: String(season.season_number), name: season.name },
                })
              }>
              <View style={s.seasonText}>
                <Text style={s.seasonName}>{season.name}</Text>
                <Text style={s.info}>
                  {seen(season) > 0 ? `${seen(season)} sur ` : ''}
                  {season.episode_count} épisode{season.episode_count > 1 ? 's' : ''}
                  {season.air_date ? ` · ${season.air_date.slice(0, 4)}` : ''}
                </Text>
                {seen(season) > 0 ? (
                  <View style={s.seasonBar}>
                    <ProgressBar thin percent={percentOf(seen(season), season.episode_count)} label={`Progression, ${season.name}`} />
                  </View>
                ) : null}
              </View>
              <Ionicons name={seen(season) >= season.episode_count ? 'checkmark-circle' : 'chevron-forward'} size={20}
                color={seen(season) >= season.episode_count ? colors.accent : colors.muted} />
            </Pressable>
          ))
        )}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  averages: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  average: { flex: 1, alignItems: 'center', backgroundColor: colors.card, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 4, borderWidth: 1, borderColor: colors.border },
  averageValue: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 4 },
  info: { color: colors.muted, fontSize: 13 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 6 },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 },
  progressTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  percent: { color: colors.accent, fontSize: 22, fontWeight: '800' },
  progressText: { color: colors.muted, fontSize: 13, marginTop: 10 },
  seasonBar: { marginTop: 6, marginRight: 14 },
  season: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  seasonText: { flex: 1, gap: 2 },
  seasonName: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
