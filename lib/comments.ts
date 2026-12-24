import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from './supabase';

// Une discussion porte sur un épisode OU sur un film.
export type Target = { episodeId: string } | { titleId: string };

// Une réaction peut aussi porter sur un commentaire.
export type ReactionTarget = Target | { commentId: string };

export type CommentSort = 'popular' | 'recent';

export type Comment = {
  id: string;
  author_id: string;
  username: string;
  body: string;
  is_hidden: boolean;
  created_at: string;
};

// Un commentaire de premier niveau, avec ses totaux.
export type RootComment = Comment & { replies: number; reactions: number };

export const REACTIONS = [
  { kind: 'like', emoji: '👍', label: 'J’aime' },
  { kind: 'love', emoji: '❤️', label: 'J’adore' },
  { kind: 'laugh', emoji: '😂', label: 'Drôle' },
  { kind: 'wow', emoji: '😱', label: 'Choqué' },
  { kind: 'sad', emoji: '😢', label: 'Triste' },
  { kind: 'fire', emoji: '🔥', label: 'Incroyable' },
] as const;

// Sur un commentaire, on ajoute le pouce vers le bas.
export const COMMENT_REACTIONS = [
  REACTIONS[0],
  { kind: 'dislike', emoji: '👎', label: 'Je n’aime pas' },
  ...REACTIONS.slice(1),
] as const;

export type ReactionKind = (typeof COMMENT_REACTIONS)[number]['kind'];
export type ReactionCount = { kind: ReactionKind; total: number; mine: boolean };

export const REPORT_REASONS = [
  { reason: 'spoiler', label: 'Spoil d’un autre épisode ou film' },
  { reason: 'harassment', label: 'Harcèlement' },
  { reason: 'hate', label: 'Propos haineux' },
  { reason: 'spam', label: 'Spam ou publicité' },
  { reason: 'illegal', label: 'Contenu illégal' },
  { reason: 'other', label: 'Autre' },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]['reason'];

export const COMMENT_MAX_LENGTH = 1000;
export const COMMENTS_PER_PAGE = 30;

const rpcParams = (target: Target) =>
  'episodeId' in target ? { p_episode_id: target.episodeId } : { p_title_id: target.titleId };
function columns(target: ReactionTarget) {
  if ('commentId' in target) return { comment_id: target.commentId };
  return 'episodeId' in target ? { episode_id: target.episodeId } : { title_id: target.titleId };
}

function toError(error: PostgrestError, fallback: string) {
  // P0001 = message écrit par notre base, par exemple la limite anti-spam.
  // Celle-ci est au « vous » dans le fichier 05, qu'on ne modifie plus.
  if (error.message.startsWith('Vous allez trop vite')) return new Error('Tu vas trop vite. Patiente un peu avant de réessayer.');
  if (error.code === 'P0001') return new Error(error.message);
  if (error.code === '42501') return new Error('Marque-le d’abord comme vu.');
  return new Error(fallback);
}

// ---------- Lecture (la base ne renvoie rien si on n'a pas vu) ----------

// Seule information disponible avant d'avoir vu : un nombre.
export async function fetchCommentCount(target: Target): Promise<number> {
  const { data, error } = await supabase.rpc('discussion_count', rpcParams(target));
  if (error) throw new Error('Impossible de charger la discussion.');
  return data;
}

export async function fetchReactions(target: Target): Promise<ReactionCount[]> {
  const { data, error } = await supabase.rpc('reaction_counts', rpcParams(target));
  if (error) throw new Error('Impossible de charger les réactions.');
  return data;
}

const COMMENT_COLUMNS = 'id, author_id, body, is_hidden, created_at';

// Les réactions de plusieurs commentaires en une seule demande.
export async function fetchCommentReactions(ids: string[]): Promise<Map<string, ReactionCount[]>> {
  const found = new Map<string, ReactionCount[]>();
  if (ids.length === 0) return found;
  const { data, error } = await supabase.rpc('comment_reaction_counts', { p_comment_ids: ids });
  if (error) throw new Error('Impossible de charger les réactions.');
  for (const { comment_id, ...count } of data as (ReactionCount & { comment_id: string })[]) {
    found.set(comment_id, [...(found.get(comment_id) ?? []), count]);
  }
  return found;
}

async function withUsernames(rows: Omit<Comment, 'username'>[]): Promise<Comment[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((row) => row.author_id))];
  const { data } = await supabase.from('profiles').select('id, username').in('id', ids);
  const names = new Map((data ?? []).map((profile) => [profile.id, profile.username]));
  return rows.map((row) => ({ ...row, username: names.get(row.author_id) ?? 'inconnu' }));
}

// Les commentaires de premier niveau, triés par la base. "offset" = combien on en a déjà.
export async function fetchComments(target: Target, sort: CommentSort, offset: number): Promise<RootComment[]> {
  const { data, error } = await supabase.rpc('list_comments', { ...rpcParams(target), p_sort: sort, p_offset: offset });
  if (error) throw new Error('Impossible de charger les commentaires.');
  return (data as RootComment[]).map((row) => ({ ...row, username: row.username ?? 'inconnu' }));
}

// Les réponses, de la plus ancienne à la plus récente. "after" sert à charger la suite.
export async function fetchReplies(parentId: string, after?: string): Promise<Comment[]> {
  let query = supabase.from('comments').select(COMMENT_COLUMNS).eq('parent_id', parentId);
  if (after) query = query.gt('created_at', after);
  const { data, error } = await query.order('created_at').limit(COMMENTS_PER_PAGE);
  if (error) throw new Error('Impossible de charger les réponses.');
  return withUsernames(data);
}

// ---------- Écriture ----------

// parentId : le commentaire auquel on répond, ou null.
export async function postComment(
  userId: string, target: Target, body: string, parentId: string | null,
): Promise<Comment> {
  const { data, error } = await supabase
    .from('comments')
    .insert({ author_id: userId, body, parent_id: parentId, ...columns(target) })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) throw toError(error, 'Ton commentaire n’a pas été envoyé. Réessaie.');
  return (await withUsernames([data]))[0];
}

export async function deleteComment(id: string) {
  const { error } = await supabase.from('comments').delete().eq('id', id);
  if (error) throw new Error('Suppression impossible. Réessaie.');
}

// Une seule réaction par personne : "current" est la réaction actuelle.
export async function setReaction(
  userId: string, target: ReactionTarget, current: ReactionKind | null, next: ReactionKind | null,
) {
  const table = supabase.from('reactions');
  const mine = { user_id: userId, ...columns(target) };
  const { error } = !next
    ? await table.delete().match(mine)
    : current
      ? await table.update({ kind: next }).match(mine)
      : await table.insert({ ...mine, kind: next });
  // 23505 = déjà réagi depuis un autre téléphone : l'écran sera rafraîchi.
  if (error && error.code !== '23505') throw toError(error, 'Ta réaction n’a pas été enregistrée.');
}

export async function reportComment(userId: string, commentId: string, reason: ReportReason, details: string) {
  const { error } = await supabase.from('reports').insert({
    reporter_id: userId,
    target_type: 'comment',
    target_id: commentId,
    reason,
    details: details.trim() || null,
  });
  if (error?.code === '23505') throw new Error('Tu as déjà signalé ce commentaire.');
  if (error) throw new Error('Signalement impossible. Réessaie.');
}

// ---------- Blocage ----------

export async function blockUser(userId: string, blockedId: string) {
  const { error } = await supabase.from('blocks').insert({ blocker_id: userId, blocked_id: blockedId });
  if (error && error.code !== '23505') throw new Error('Blocage impossible. Réessaie.');
}

export async function unblockUser(userId: string, blockedId: string) {
  const { error } = await supabase.from('blocks').delete().match({ blocker_id: userId, blocked_id: blockedId });
  if (error) throw new Error('Déblocage impossible. Réessaie.');
}

export async function fetchBlockedUsers(): Promise<{ user_id: string; username: string }[]> {
  const { data, error } = await supabase.rpc('my_blocked_users');
  if (error) throw new Error('Impossible de charger la liste.');
  return data;
}

// "2026-12-23T10:00:00Z" devient "il y a 5 min"
export function timeAgo(date: string) {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 60 * 24) return `il y a ${Math.floor(minutes / 60)} h`;
  if (minutes < 60 * 24 * 7) return `il y a ${Math.floor(minutes / (60 * 24))} j`;
  return `le ${date.slice(0, 10).split('-').reverse().join('/')}`;
}
