import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View, type ViewInstance } from 'react-native';
import { useAuth } from './auth';
import { CommentThread } from './CommentThread';
import {
  blockUser, COMMENT_MAX_LENGTH, COMMENTS_PER_PAGE, deleteComment, fetchCommentCount, fetchCommentReactions,
  fetchComments, fetchReactions, postComment, REACTIONS, setReaction,
  type Comment, type CommentSort, type ReactionCount, type ReactionKind, type RootComment, type Target,
} from './comments';
import { LoadError } from './LoadError';
import { ReportModal } from './ReportModal';
import { colors } from './theme';
import { useAction } from './useAction';

const SORTS: { sort: CommentSort; label: string }[] = [
  { sort: 'popular', label: 'Populaires' },
  { sort: 'recent', label: 'Récents' },
];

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
  onComposerFocus?: (view: ViewInstance | null) => void;
};

export function Discussion({ kind, id, seen, busy, onSeen, onComposerFocus }: DiscussionProps) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const target: Target = useMemo(() => (kind === 'episode' ? { episodeId: id } : { titleId: id }), [kind, id]);

  const [count, setCount] = useState<number | null>(null);
  const [comments, setComments] = useState<RootComment[] | null>(null);
  const [commentReactions, setCommentReactions] = useState<Map<string, ReactionCount[]>>(new Map());
  const [sort, setSort] = useState<CommentSort>('popular');
  const [version, setVersion] = useState(0); // change à chaque rechargement complet
  const [hasMore, setHasMore] = useState(false);
  const [reactions, setReactions] = useState<ReactionCount[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy: working, run } = useAction();
  const composer = useRef<ViewInstance>(null);
  const [reported, setReported] = useState<string | null>(null);

  const load = useCallback(
    async (isActive: () => boolean = () => true) => {
      setError(null);
      try {
        const [newCount, newComments, newReactions] = await Promise.all([
          fetchCommentCount(target),
          seen ? fetchComments(target, sort, 0) : null,
          seen ? fetchReactions(target) : [],
        ]);
        const newCommentReactions = await fetchCommentReactions((newComments ?? []).map((comment) => comment.id));
        if (!isActive()) return;
        setCommentReactions(newCommentReactions);
        setVersion((current) => current + 1);
        setCount(newCount);
        setComments(newComments);
        setHasMore(newComments?.length === COMMENTS_PER_PAGE);
        setReactions(newReactions);
      } catch (e) {
        if (isActive()) setError((e as Error).message);
      }
    },
    [target, seen, sort],
  );

  useEffect(() => {
    let active = true;
    setComments(null); // rien de la discussion ne reste en mémoire si on la reverrouille
    if (!seen) setReactions([]);
    load(() => active);
    return () => {
      active = false;
    };
  }, [load, seen]);

  const send = () =>
    run(async () => {
      if (!userId) return;
      const added = await postComment(userId, target, draft.trim(), null);
      setDraft('');
      setComments((current) => [{ ...added, replies: 0, reactions: 0 }, ...(current ?? [])]);
      setCount((current) => (current ?? 0) + 1);
    });

  const loadMore = () =>
    run(async () => {
      const known = comments ?? [];
      const older = await fetchComments(target, sort, known.length);
      const olderReactions = await fetchCommentReactions(older.map((comment) => comment.id));
      const ids = new Set(known.map((comment) => comment.id));
      setCommentReactions((current) => new Map([...current, ...olderReactions]));
      // Le classement a pu bouger entre-temps : on évite les doublons.
      setComments([...known, ...older.filter((comment) => !ids.has(comment.id))]);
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
    Alert.alert('Supprimer ce commentaire ?', 'Ses réponses seront aussi supprimées. Cette action est définitive.', [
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

      <View ref={composer}>
        <TextInput style={s.input} value={draft} onChangeText={setDraft} multiline
          onFocus={() => onComposerFocus?.(composer.current)}
          maxLength={COMMENT_MAX_LENGTH} placeholder={`Que pensez-vous de ${thing} ?`} placeholderTextColor={colors.muted}
          accessibilityLabel="Votre commentaire" />
      </View>
      <Text style={s.hint}>
        Visible par toutes les personnes qui ont vu {thing}, même si votre profil est privé. Ne dévoilez pas la suite !
        {draft.length > COMMENT_MAX_LENGTH - 100 ? ` (${draft.length}/${COMMENT_MAX_LENGTH})` : ''}
      </Text>
      <Pressable style={[s.button, (waiting || !draft.trim()) && s.disabled]} disabled={waiting || !draft.trim()}
        onPress={send} accessibilityRole="button">
        <Text style={s.buttonText}>Publier</Text>
      </Pressable>

      {count ? (
        <View style={s.sorts} accessibilityRole="radiogroup">
          {SORTS.map((item) => (
            <Pressable key={item.sort} style={[s.sort, item.sort === sort && s.sortActive]} onPress={() => setSort(item.sort)}
              accessibilityRole="radio" accessibilityState={{ checked: item.sort === sort }}>
              <Text style={s.sortText}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {comments === null ? (
        <ActivityIndicator style={s.loading} color={colors.accent} />
      ) : (
        comments.map((comment) => (
          <CommentThread key={`${version}:${comment.id}`} comment={comment} target={target} userId={userId ?? ''}
            reactions={commentReactions.get(comment.id) ?? []} onComposerFocus={onComposerFocus}
            onReplied={() => setCount((current) => (current ?? 0) + 1)}
            onReport={(item) => setReported(item.id)} onBlock={askBlock} onDelete={askDelete} />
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
  sorts: { flexDirection: 'row', gap: 8, marginTop: 20 },
  sort: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  sortActive: { borderColor: colors.accent, backgroundColor: 'rgba(124, 92, 255, 0.25)' },
  sortText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  more: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, alignItems: 'center', marginTop: 16 },
});
