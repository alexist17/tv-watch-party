import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COMMENT_REACTIONS, fetchCommentReactions, setReaction, type ReactionCount, type ReactionKind } from './comments';
import { colors } from './theme';
import { useAction } from './useAction';

type Props = { commentId: string; userId: string; initial: ReactionCount[] };

// 👍 et 👎 toujours visibles, les autres seulement si elles sont utilisées.
// Le bouton "+" montre toutes les réactions possibles.
export function CommentReactions({ commentId, userId, initial }: Props) {
  const [counts, setCounts] = useState(initial);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  const react = (next: ReactionKind) =>
    run(async () => {
      const current = counts.find((item) => item.mine)?.kind ?? null;
      await setReaction(userId, { commentId }, current, current === next ? null : next);
      setCounts((await fetchCommentReactions([commentId])).get(commentId) ?? []);
      setOpen(false);
    });

  const shown = COMMENT_REACTIONS.filter(
    ({ kind }) => open || kind === 'like' || kind === 'dislike' || counts.some((item) => item.kind === kind),
  );

  return (
    <View style={s.row}>
      {shown.map(({ kind, emoji, label }) => {
        const found = counts.find((item) => item.kind === kind);
        return (
          <Pressable key={kind} style={[s.chip, found?.mine && s.mine]} disabled={busy} onPress={() => react(kind)}
            accessibilityRole="button" accessibilityState={{ selected: !!found?.mine }}
            accessibilityLabel={`${label}, ${found?.total ?? 0}, sur ce commentaire`}>
            <Text style={s.emoji}>{emoji}</Text>
            {found ? <Text style={s.total}>{found.total}</Text> : null}
          </Pressable>
        );
      })}
      <Pressable style={s.chip} onPress={() => setOpen(!open)} accessibilityRole="button"
        accessibilityLabel={open ? 'Moins de réactions' : 'Plus de réactions'}>
        <Text style={s.total}>{open ? '−' : '+'}</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 40, minHeight: 34, paddingHorizontal: 9, borderRadius: 17, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  mine: { borderColor: colors.accent, backgroundColor: 'rgba(124, 92, 255, 0.25)' },
  emoji: { fontSize: 15 },
  total: { color: colors.muted, fontSize: 13, fontWeight: '700' },
});
