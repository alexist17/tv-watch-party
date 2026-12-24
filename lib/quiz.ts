import { supabase } from './supabase';

// Le quiz du jour. Tout est décidé par le serveur (fichier SQL 07) : l'app ne
// reçoit la bonne réponse qu'après avoir envoyé celle du joueur.

export type QuizQuestion = {
  day: string;
  position: number;
  total: number;
  question: string;
  choices: string[];
  seconds_total: number;
  seconds_left: number;
};

export type QuizResult = {
  position: number;
  choice: number | null;
  is_correct: boolean;
  is_late: boolean;
  correct_choice: number;
  explanation: string | null;
  xp_gained: number;
  finished: boolean;
};

export type QuizSummary = {
  day: string;
  total: number;
  answered: number;
  score: number;
  xp: number;
  finished: boolean;
  results: {
    position: number;
    question: string;
    is_correct: boolean;
    your_answer: string | null;
    correct_answer: string;
  }[];
};

const MESSAGES: Record<string, string> = {
  too_fast: 'Vous allez trop vite. Patientez une minute avant de réessayer.',
  not_authenticated: 'Votre session a expiré. Reconnectez-vous.',
};

type Reply<S extends string, T> = { status: S } & T;

async function call<T extends { status: string }>(name: string, params?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, params);
  if (error || !data) throw new Error('Connexion impossible. Vérifiez votre accès à Internet.');
  if (MESSAGES[data.status]) throw new Error(MESSAGES[data.status]);
  return data as T;
}

export function fetchQuizStatus() {
  return call<Reply<'no_quiz', object> | Reply<'ok', QuizSummary & { started: boolean }>>('quiz_status');
}

export function fetchNextQuestion() {
  return call<Reply<'no_quiz', object> | Reply<'question', QuizQuestion> | Reply<'finished', QuizSummary>>('next_quiz_question');
}

// choice = null quand le temps est écoulé. Renvoyer la même réponse après une
// coupure est sans danger : le serveur garde toujours la première.
export async function sendAnswer(question: QuizQuestion, choice: number | null) {
  const reply = await call<Reply<'answered' | 'already_answered', QuizResult> | Reply<'invalid' | 'not_served', object>>(
    'answer_quiz', { p_day: question.day, p_position: question.position, p_choice: choice });
  if (!('correct_choice' in reply)) throw new Error('Cette réponse n’a pas pu être enregistrée.');
  return reply;
}
