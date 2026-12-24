import type { ComponentType } from 'react';
import { quizGame } from './QuizGame';

// Ce que l'écran d'un jeu reçoit. Le chronomètre, l'envoi de la réponse, les
// erreurs et le score sont gérés par le moteur (RoundView) : un jeu ne s'occupe
// que de son affichage.
export type BoardProps = {
  view: any; // la manche, sans la solution
  response: any; // la réponse déjà envoyée (null = aucune)
  reveal: any; // la solution, après la réponse (null avant)
  disabled: boolean;
  onAnswer: (response: object) => void;
};

export type Game = {
  name: string;
  rules: (total: number, seconds: number) => string;
  Board: ComponentType<BoardProps>;
  Recap: ComponentType<{ result: any }>; // une manche dans le bilan final
};

// Ajouter un jeu : écrire son fichier, puis une ligne ici. La clé est le nom du
// jeu dans la base (table arena_formats).
const GAMES: Record<string, Game> = {
  quiz: quizGame,
};

// undefined = jeu plus récent que cette version de l'app.
export function gameFor(format: string): Game | undefined {
  return GAMES[format];
}
