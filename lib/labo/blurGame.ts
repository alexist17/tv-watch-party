// Les règles de la démo « Image floue ». Aucun affichage ici, aucun réseau.
//
// ATTENTION : c'est une DÉMO, elle n'est PAS protégée contre la triche.
// La solution, le chronomètre, le score et les images nettes sont dans le
// téléphone. Dans le vrai jeu, tout cela restera sur le serveur.

export const ROUNDS = 5;
export const LEVELS = 5; // de très flou à net
export const SECONDS = 20;
export const PENALTY_SECONDS = 3;
export const MAX_MISTAKES = 2; // à la 2e erreur, la manche vaut 0

export const SUBJECTS = {
  etoile: 'Une étoile',
  maison: 'Une maison',
  arbre: 'Un arbre',
  voiture: 'Une voiture',
  poisson: 'Un poisson',
  cle: 'Une clé',
  parapluie: 'Un parapluie',
  bateau: 'Un bateau',
  champignon: 'Un champignon',
  tasse: 'Une tasse',
  fleur: 'Une fleur',
  montagne: 'Une montagne',
};
export type Subject = keyof typeof SUBJECTS;
export type BlurRound = { answer: Subject; choices: Subject[] };

const CHOICES_PER_ROUND = [4, 4, 5, 5, 6];

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Tire 5 images différentes, sans reprendre celles de la partie précédente.
export function drawGame(previous: BlurRound[] = []): BlurRound[] {
  const all = Object.keys(SUBJECTS) as Subject[];
  const fresh = all.filter((subject) => !previous.some((round) => round.answer === subject));
  return shuffle(fresh).slice(0, ROUNDS).map((answer, index) => {
    const others = shuffle(all.filter((subject) => subject !== answer)).slice(0, CHOICES_PER_ROUND[index] - 1);
    return { answer, choices: shuffle([answer, ...others]) };
  });
}

// Niveau de netteté, de 0 à 4. Il suit le temps réel : se tromper coûte du
// temps, mais n'aide pas à voir plus net.
export function levelAt(realSeconds: number) {
  return Math.min(LEVELS - 1, Math.floor(realSeconds / (SECONDS / LEVELS)));
}

// 167 points pour la réponse, plus 33 au maximum pour la vitesse. Même sur cinq
// manches, la vitesse (165) vaut moins qu'une bonne réponse.
export function pointsFor(countedSeconds: number) {
  if (countedSeconds >= SECONDS) return 0;
  return 167 + Math.floor(33 * Math.min(1, (SECONDS - countedSeconds) / (SECONDS - 2)));
}
