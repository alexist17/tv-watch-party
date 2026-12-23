import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type ViewInstance } from 'react-native';
import { CommentReactions } from './CommentReactions';
import {
  COMMENT_MAX_LENGTH, COMMENTS_PER_PAGE, fetchCommentReactions, fetchReplies, postComment, timeAgo,
  type Comment, type ReactionCount, type RootComment, type Target,
} from './comments';
import { colors } from './theme';
import { useAction } from './useAction';

type Actions = {
  onReport: (comment: Comment) => void;
  onBlock: (comment: Comment) => void;
  onDelete: (comment: Comment) => void;
};

type ItemProps = Actions & {
  comment: Comment;
  userId: string;
  reactions: ReactionCount[];
  onReply: () => void;
};

function CommentItem({ comment, userId, reactions, onReply, onReport, onBlock, onDelete }: ItemProps) {
  const mine = comment.author_id === userId;
  const actions = [
    { label: 'Répondre', onPress: onReply },
    ...(mine
      ? [{ label: 'Supprimer', onPress: () => onDelete(comment) }]
      : [
          { label: 'Signaler', onPress: () => onReport(comment) },
          { label: 'Bloquer', onPress: () => onBlock(comment) },
        ]),
  ];
  return (
    <View>
      <Text style={s.author}>
        @{comment.username} <Text style={s.date}>· {timeAgo(comment.created_at)}</Text>
      </Text>
      {comment.is_hidden ? <Text style={s.hidden}>Masqué par la modération</Text> : null}
      <Text style={s.body}>{comment.body}</Text>
      <CommentReactions commentId={comment.id} userId={userId} initial={reactions} />
      <View style={s.actions}>
        {actions.map(({ label, onPress }) => (
          <Pressable key={label} onPress={onPress} hitSlop={8} accessibilityRole="button">
            <Text style={s.action}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

type Props = Actions & {
  comment: RootComment;
  target: Target;
  userId: string;
  reactions: ReactionCount[];
  onReplied: () => void;
  onComposerFocus?: (view: ViewInstance | null) => void;
};

// Un commentaire, ses réponses et la zone pour y répondre.
export function CommentThread({ comment, target, userId, reactions, onReplied, onComposerFocus, ...actions }: Props) {
  const [total, setTotal] = useState(comment.replies);
  const [replies, setReplies] = useState<Comment[] | null>(null); // null = réponses repliées
  const [replyReactions, setReplyReactions] = useState<Map<string, ReactionCount[]>>(new Map());
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // null = zone de réponse fermée
  const composer = useRef<ViewInstance>(null);
  const { busy, run } = useAction();

  async function load(after?: string) {
    const found = await fetchReplies(comment.id, after);
    const foundReactions = await fetchCommentReactions(found.map((reply) => reply.id));
    setReplyReactions((current) => new Map([...(after ? current : []), ...foundReactions]));
    setReplies((current) => (after ? [...(current ?? []), ...found] : found));
    setHasMore(found.length === COMMENTS_PER_PAGE);
  }

  // Répondre à une réponse : on reste dans le même fil, en citant la personne.
  const startReply = (to?: Comment) => setDraft((current) => current || (to ? `@${to.username} ` : ''));

  const send = () =>
    run(async () => {
      if (!draft?.trim()) return;
      const added = await postComment(userId, target, draft.trim(), comment.id);
      setDraft(null);
      setTotal((current) => current + 1);
      onReplied();
      // Fil replié ou incomplet : on le recharge. Sinon on ajoute la réponse à la fin.
      if (replies === null) await load();
      else if (!hasMore) setReplies([...replies, added]);
    });

  return (
    <View style={s.thread}>
      <CommentItem comment={comment} userId={userId} reactions={reactions} onReply={() => startReply()} {...actions} />

      {total > 0 ? (
        <Pressable style={s.toggle} disabled={busy} hitSlop={8} accessibilityRole="button"
          onPress={() => (replies ? setReplies(null) : run(() => load()))}>
          <Text style={s.toggleText}>
            {replies ? 'Masquer les réponses' : `Voir ${total > 1 ? `les ${total} réponses` : 'la réponse'}`}
          </Text>
        </Pressable>
      ) : null}

      {replies?.map((reply) => (
        <View key={reply.id} style={s.reply}>
          <CommentItem comment={reply} userId={userId} reactions={replyReactions.get(reply.id) ?? []}
            onReply={() => startReply(reply)} {...actions} />
        </View>
      ))}
      {replies && hasMore ? (
        <Pressable style={s.toggle} disabled={busy} hitSlop={8} accessibilityRole="button"
          onPress={() => run(() => load(replies.at(-1)?.created_at))}>
          <Text style={s.toggleText}>Voir plus de réponses</Text>
        </Pressable>
      ) : null}

      {draft !== null ? (
        <View ref={composer} style={s.composer}>
          <TextInput style={s.input} value={draft} onChangeText={setDraft} multiline autoFocus
            maxLength={COMMENT_MAX_LENGTH} placeholder={`Répondre à @${comment.username}`}
            placeholderTextColor={colors.muted} accessibilityLabel="Votre réponse"
            onFocus={() => onComposerFocus?.(composer.current)} />
          <View style={s.composerActions}>
            <Pressable onPress={() => setDraft(null)} hitSlop={8} accessibilityRole="button">
              <Text style={s.action}>Annuler</Text>
            </Pressable>
            <Pressable style={[s.send, (busy || !draft.trim()) && s.disabled]} disabled={busy || !draft.trim()}
              onPress={send} accessibilityRole="button">
              <Text style={s.sendText}>Envoyer</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  thread: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 16, paddingTop: 14 },
  author: { color: colors.text, fontSize: 14, fontWeight: '700' },
  date: { color: colors.muted, fontWeight: '400', fontSize: 13 },
  hidden: { color: colors.muted, fontSize: 13, fontStyle: 'italic', marginTop: 4 },
  body: { color: colors.text, fontSize: 15, lineHeight: 21, marginTop: 5 },
  actions: { flexDirection: 'row', gap: 20, marginTop: 12 },
  action: { color: colors.muted, fontSize: 13, textDecorationLine: 'underline' },
  toggle: { marginTop: 14, alignSelf: 'flex-start' },
  toggleText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  reply: { marginTop: 14, marginLeft: 8, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: colors.border },
  composer: { marginTop: 14 },
  input: { backgroundColor: colors.bg, color: colors.text, borderRadius: 12, padding: 12, fontSize: 15, minHeight: 60, textAlignVertical: 'top', borderWidth: 1, borderColor: colors.border },
  composerActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 20, marginTop: 10 },
  send: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 18 },
  sendText: { color: colors.text, fontWeight: '700' },
  disabled: { opacity: 0.5 },
});
