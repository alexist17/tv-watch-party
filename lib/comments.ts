import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from './supabase';

// Une discussion porte sur un épisode OU sur un film.
export type Target = { episodeId: string } | { titleId: string };

export type Comment = {
  id: string;
  author_id: string;
  username: string;
  body: string;
  is_hidden: boolean;
  created_at: string;
};

export const REACTIONS = [
  { kind: 'like', emoji: '👍', label: 'J’aime' },
  { kind: 'love', emoji: '❤️', label: 'J’adore' },
  { kind: 'laugh', emoji: '😂', label: 'Drôle' },
  { kind: 'wow', emoji: '😱', label: 'Choqué' },
  { kind: 'sad', emoji: '😢', label: 'Triste' },
  { kind: 'fire', emoji: '🔥', label: 'Incroyable' },
] as const;

export type ReactionKind = (typeof REACTIONS)[number]['kind'];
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
const columns = (target: Target) =>
  'episodeId' in target ? { episode_id: target.episodeId } : { title_id: target.titleId };

function toError(error: PostgrestError, fallback: string) {
  // P0001 = message écrit par notre base, par exemple la limite anti-spam.
  if (error.code === 'P0001') return new Error(error.message);
  if (error.code === '42501') return new Error('Marquez-le d’abord comme vu.');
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

async function withUsernames(rows: Omit<Comment, 'username'>[]): Promise<Comment[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((row) => row.author_id))];
  const { data } = await supabase.from('profiles').select('id, username').in('id', ids);
  const names = new Map((data ?? []).map((profile) => [profile.id, profile.username]));
  return rows.map((row) => ({ ...row, username: names.get(row.author_id) ?? 'inconnu' }));
}

// Du plus récent au plus ancien. "before" sert à charger la suite.
export async function fetchComments(target: Target, before?: string): Promise<Comment[]> {
  const [[column, id]] = Object.entries(columns(target));
  let query = supabase.from('comments').select(COMMENT_COLUMNS).eq(column, id);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(COMMENTS_PER_PAGE);
  if (error) throw new Error('Impossible de charger les commentaires.');
  return withUsernames(data);
}

// ---------- Écriture ----------

export async function postComment(userId: string, target: Target, body: string): Promise<Comment> {
  const { data, error } = await supabase
    .from('comments')
    .insert({ author_id: userId, body, ...columns(target) })
    .select(COMMENT_COLUMNS)
    .single();
  if (error) throw toError(error, 'Votre commentaire n’a pas été envoyé. Réessayez.');
  return (await withUsernames([data]))[0];
}

export async function deleteComment(id: string) {
  const { error } = await supabase.from('comments').delete().eq('id', id);
  if (error) throw new Error('Suppression impossible. Réessayez.');
}

// Une seule réaction par personne : "current" est la réaction actuelle.
export async function setReaction(userId: string, target: Target, current: ReactionKind | null, next: ReactionKind | null) {
  const table = supabase.from('reactions');
  const mine = { user_id: userId, ...columns(target) };
  const { error } = !next
    ? await table.delete().match(mine)
    : current
      ? await table.update({ kind: next }).match(mine)
      : await table.insert({ ...mine, kind: next });
  // 23505 = déjà réagi depuis un autre téléphone : l'écran sera rafraîchi.
  if (error && error.code !== '23505') throw toError(error, 'Votre réaction n’a pas été enregistrée.');
}

export async function reportComment(userId: string, commentId: string, reason: ReportReason, details: string) {
  const { error } = await supabase.from('reports').insert({
    reporter_id: userId,
    target_type: 'comment',
    target_id: commentId,
    reason,
    details: details.trim() || null,
  });
  if (error?.code === '23505') throw new Error('Vous avez déjà signalé ce commentaire.');
  if (error) throw new Error('Signalement impossible. Réessayez.');
}

// ---------- Blocage ----------

export async function blockUser(userId: string, blockedId: string) {
  const { error } = await supabase.from('blocks').insert({ blocker_id: userId, blocked_id: blockedId });
  if (error && error.code !== '23505') throw new Error('Blocage impossible. Réessayez.');
}

export async function unblockUser(userId: string, blockedId: string) {
  const { error } = await supabase.from('blocks').delete().match({ blocker_id: userId, blocked_id: blockedId });
  if (error) throw new Error('Déblocage impossible. Réessayez.');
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
