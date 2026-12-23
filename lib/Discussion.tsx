import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from './auth';
import {
  blockUser, COMMENT_MAX_LENGTH, COMMENTS_PER_PAGE, deleteComment, fetchCommentCount, fetchComments, fetchReactions,
  postComment, REACTIONS, setReaction, timeAgo, type Comment, type ReactionCount, type ReactionKind, type Target,
} from './comments';
import { LoadError } from './LoadError';
import { ReportModal } from './ReportModal';
import { colors } from './theme';

// Faux texte affiché flouté. Les vrais commentaires ne sont jamais envoyés
// au téléphone avant que l'épisode ou le film soit marqué comme vu.
const FAKE_COMMENTS = [
  'Vous lirez ce commentaire quand vous aurez tout regardé',
  'Patience, la discussion vous attend ici',
  'Encore un peu de courage avant de tout savoir',
];

export type DiscussionProps = {
  kind: 'episode' | 'film';
  id: string;
  seen: boolean;
  busy: boolean;
  onSeen: () => void; // appui sur "J'ai vu"
  onComposerFocus?: () => void;
};

export function Discussion({ kind, id, seen, busy, onSeen, onComposerFocus }: DiscussionProps) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const target: Target = useMemo(() => (kind === 'episode' ? { episodeId: id } : { titleId: id }), [kind, id]);

  const [count, setCount] = useState<number | null>(null);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [reactions, setReactions] = useState<ReactionCount[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [reported, setReported] = useState<string | null>(null);

  const load = useCallback(
    async (isActive: () => boolean = () => true) => {
      setError(null);
      try {
        const [newCount, newComments, newReactions] = await Promise.all([
          fetchCommentCount(target),
          seen ? fetchComments(target) : null,
          seen ? fetchReactions(target) : [],
        ]);
        if (!isActive()) return;
        setCount(newCount);
        setComments(newComments);
        setHasMore(newComments?.length === COMMENTS_PER_PAGE);
        setReactions(newReactions);
      } catch (e) {
        if (isActive()) setError((e as Error).message);
      }
    },
    [target, seen],
  );

  useEffect(() => {
    let active = true;
    setComments(null); // rien de la discussion ne reste en mémoire si on la reverrouille
    setReactions([]);
    load(() => active);
    return () => {
      active = false;
    };
  }, [load]);

  async function run(action: () => Promise<void>) {
    setWorking(true);
    try {
      await action();
    } catch (e) {
      Alert.alert('Oups', (e as Error).message);
    }
    setWorking(false);
  }

  const send = () =>
    run(async () => {
      if (!userId) return;
      const added = await postComment(userId, target, draft.trim());
      setDraft('');
      setComments((current) => [added, ...(current ?? [])]);
      setCount((current) => (current ?? 0) + 1);
    });

  const loadMore = () =>
    run(async () => {
      const older = await fetchComments(target, comments?.at(-1)?.created_at);
      setComments((current) => [...(current ?? []), ...older]);
      setHasMore(older.length === COMMENTS_PER_PAGE);
    });

  const react = (next: ReactionKind) =>
    run(async () => {
      if (!userId) return;
      const current = reactions.find((item) => item.mine)?.kind ?? null;
      await setReaction(userId, target, current, current === next ? null : next);
      setReactions(await fetchReactions(target));
    });

  function askDelete(comment: Comment) {
    Alert.alert('Supprimer ce commentaire ?', 'Cette action est définitive.', [
      { text: 'Annuler', style: 'cancel' },
      { text: 'Supprimer', style: 'destructive', onPress: () => run(async () => { await deleteComment(comment.id); await load(); }) },
    ]);
  }

  function askBlock(comment: Comment) {
    Alert.alert(
      `Bloquer @${comment.username} ?`,
      'Vous ne verrez plus vos commentaires ni vos réactions, dans les deux sens. Vous pourrez débloquer cette personne depuis votre profil.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Bloquer', style: 'destructive',
          onPress: () => run(async () => { if (userId) { await blockUser(userId, comment.author_id); await load(); } }),
        },
      ],
    );
  }

  // On attend la fin du chargement, sinon il pourrait écraser un nouveau commentaire.
  const waiting = working || comments === null;
  const thing = kind === 'episode' ? 'cet épisode' : 'ce film';
  const countText = !count ? 'Aucun commentaire' : `${count} commentaire${count > 1 ? 's' : ''}`;

  if (error) {
    return <View style={s.card}><LoadError message={error} onRetry={() => load()} /></View>;
  }

  if (!seen) {
    return (
      <View style={s.card}>
        <Text style={s.title}>🔒 {count === null ? 'Discussion' : countText}</Text>
        <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {FAKE_COMMENTS.map((text) => <Text key={text} style={s.blurred} numberOfLines={1}>{text}</Text>)}
        </View>
        <Text style={s.hint}>Pour éviter les spoils, la discussion s’ouvre quand vous avez vu {thing}.</Text>
        <Pressable style={[s.button, busy && s.disabled]} disabled={busy} onPress={onSeen} accessibilityRole="button">
          <Text style={s.buttonText}>J’ai vu {thing}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={s.card}>
      <Text style={s.title}>{countText}</Text>

      <View style={s.reactions}>
        {REACTIONS.map(({ kind: reaction, emoji, label }) => {
          const found = reactions.find((item) => item.kind === reaction);
          return (
            <Pressable key={reaction} style={[s.reaction, found?.mine && s.reactionMine]} disabled={waiting}
              onPress={() => react(reaction)} accessibilityRole="button" accessibilityState={{ selected: !!found?.mine }}
              accessibilityLabel={`${label}, ${found?.total ?? 0}`}>
              <Text style={s.emoji}>{emoji}</Text>
              <Text style={s.reactionTotal}>{found?.total ?? 0}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextInput style={s.input} value={draft} onChangeText={setDraft} onFocus={onComposerFocus} multiline
        maxLength={COMMENT_MAX_LENGTH} placeholder={`Que pensez-vous de ${thing} ?`} placeholderTextColor={colors.muted}
        accessibilityLabel="Votre commentaire" />
      <Text style={s.hint}>
        Visible par toutes les personnes qui ont vu {thing}, même si votre profil est privé. Ne dévoilez pas la suite !
        {draft.length > COMMENT_MAX_LENGTH - 100 ? ` (${draft.length}/${COMMENT_MAX_LENGTH})` : ''}
      </Text>
      <Pressable style={[s.button, (waiting || !draft.trim()) && s.disabled]} disabled={waiting || !draft.trim()}
        onPress={send} accessibilityRole="button">
        <Text style={s.buttonText}>Publier</Text>
      </Pressable>

      {comments === null ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : (
        comments.map((comment) => (
          <View key={comment.id} style={s.comment}>
            <Text style={s.author}>
              @{comment.username} <Text style={s.date}>· {timeAgo(comment.created_at)}</Text>
            </Text>
            {comment.is_hidden ? <Text style={s.hiddenLabel}>Masqué par la modération</Text> : null}
            <Text style={s.body}>{comment.body}</Text>
            <View style={s.actions}>
              {comment.author_id === userId ? (
                <Pressable onPress={() => askDelete(comment)} disabled={working} hitSlop={10} accessibilityRole="button">
                  <Text style={s.action}>Supprimer</Text>
                </Pressable>
              ) : (
                <>
                  <Pressable onPress={() => setReported(comment.id)} hitSlop={10} accessibilityRole="button">
                    <Text style={s.action}>Signaler</Text>
                  </Pressable>
                  <Pressable onPress={() => askBlock(comment)} disabled={working} hitSlop={10} accessibilityRole="button">
                    <Text style={s.action}>Bloquer</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        ))
      )}
      {hasMore ? (
        <Pressable style={s.more} onPress={loadMore} disabled={working} accessibilityRole="button">
          <Text style={s.buttonText}>Voir plus de commentaires</Text>
        </Pressable>
      ) : null}

      {reported && userId ? (
        <ReportModal userId={userId} commentId={reported} onClose={() => setReported(null)} />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 12 },
  // Texte transparent + ombre large = effet flouté, sur iPhone comme sur Android.
  blurred: {
    color: 'transparent', fontSize: 15, lineHeight: 26, paddingHorizontal: 6,
    textShadowColor: 'rgba(255, 255, 255, 0.7)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 10 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 14, alignItems: 'center', marginTop: 14 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  reactions: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  reaction: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  reactionMine: { borderColor: colors.accent, backgroundColor: 'rgba(124, 92, 255, 0.25)' },
  emoji: { fontSize: 20 },
  reactionTotal: { color: colors.muted, fontSize: 12, fontWeight: '700', marginTop: 2 },
  input: { backgroundColor: colors.bg, color: colors.text, borderRadius: 12, padding: 12, fontSize: 15, minHeight: 80, textAlignVertical: 'top', borderWidth: 1, borderColor: colors.border },
  loading: { marginTop: 20 },
  comment: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 16, paddingTop: 14 },
  author: { color: colors.text, fontSize: 14, fontWeight: '700' },
  date: { color: colors.muted, fontWeight: '400', fontSize: 13 },
  hiddenLabel: { color: colors.muted, fontSize: 13, fontStyle: 'italic', marginTop: 4 },
  body: { color: colors.text, fontSize: 15, lineHeight: 21, marginTop: 5 },
  actions: { flexDirection: 'row', gap: 20, marginTop: 10 },
  action: { color: colors.muted, fontSize: 13, textDecorationLine: 'underline' },
  more: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, alignItems: 'center', marginTop: 16 },
});
