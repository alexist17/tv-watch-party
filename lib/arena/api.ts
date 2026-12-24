import { supabase } from '../supabase';

// Le moteur de défis. Tout est décidé par le serveur (fichier SQL 08) : l'app ne
// reçoit la solution d'une manche qu'après avoir envoyé la réponse du joueur.
//
// "view" (avant la réponse) et "reveal" (après) dépendent du jeu : chaque jeu
// décrit les siens dans son propre fichier.

export type RoundStep = {
  challenge_id: string;
  format: string;
  position: number;
  total: number;
  seconds_total: number;
  seconds_left: number;
  view: unknown;
};

export type RoundResult = {
  position: number;
  is_correct: boolean;
  is_late: boolean;
  points: number;
  xp_gained: number;
  finished: boolean;
  reveal: unknown;
};

export type Summary = {
  challenge_id: string;
  day: string;
  format: string;
  total: number;
  seconds: number;
  started: boolean;
  answered: number;
  correct: number;
  score: number;
  time_ms: number;
  xp: number;
  finished: boolean;
  results: { position: number; is_correct: boolean; points: number }[];
};

// Un refus du serveur, avec son "status" pour que l'écran sache quoi proposer.
export class ArenaError extends Error {
  constructor(message: string, readonly status: string) {
    super(message);
  }
}

const NO_CHALLENGE = 'Ce défi n’est plus disponible. Le défi du jour t’attend dans l’onglet Jouer.';
const MESSAGES: Record<string, string> = {
  too_fast: 'Doucement ! Attends une petite minute, puis réessaie.',
  not_authenticated: 'Ta session a expiré. Reconnecte-toi.',
  not_available: NO_CHALLENGE,
  not_served: NO_CHALLENGE,
  invalid: 'Cette réponse n’a pas été comprise. Choisis à nouveau.',
};

async function call<T extends { status: string }>(name: string, params?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, params);
  if (error || !data) throw new Error('Connexion impossible. Vérifie ton accès à Internet.');
  if (MESSAGES[data.status]) throw new ArenaError(MESSAGES[data.status], data.status);
  return data as T;
}

export function fetchDailyChallenge() {
  return call<{ status: 'no_challenge' } | ({ status: 'ok' } & Summary)>('daily_challenge');
}

export function fetchNextRound(challengeId: string) {
  return call<({ status: 'round' } & RoundStep) | ({ status: 'finished' } & Summary)>('next_round', { p_challenge: challengeId });
}

// "already_answered" : la manche était déjà jouée, on reçoit le premier résultat.
// response = null quand le temps est écoulé. Renvoyer la même réponse après une
// coupure est sans danger : le serveur garde toujours la première.
export function sendAnswer(round: RoundStep, response: object | null) {
  return call<{ status: 'answered' | 'already_answered' } & RoundResult>('answer_round', {
    p_challenge: round.challenge_id, p_position: round.position, p_response: response,
  });
}

// 83400 devient "1 min 23,4 s"
export function formatTime(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const seconds = (Math.floor((ms % 60_000) / 100) / 10).toFixed(1).replace('.', ',');
  return minutes ? `${minutes} min ${seconds} s` : `${seconds} s`;
}
