import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../theme';
import type { BoardProps, Game } from './games';

type View = { question: string; choices: string[] };
type Reveal = {
  question: string;
  choice: number | null;
  your_answer: string | null;
  correct_choice: number;
  correct_answer: string;
};

function Board({ view, response, reveal, disabled, onAnswer }: BoardProps) {
  const { question, choices } = view as View;
  const solution = reveal as Reveal | null;
  // Après la réponse, c'est le choix gardé par le serveur qui compte.
  const picked = solution ? solution.choice : (response as { choice: number } | null)?.choice;

  return (
    <>
      <Text style={s.question}>{question}</Text>
      {choices.map((text, index) => {
        const isRight = solution?.correct_choice === index;
        const isMistake = !!solution && solution.choice === index && !isRight;
        return (
          <Pressable key={index} accessibilityRole="button" disabled={disabled} onPress={() => onAnswer({ choice: index })}
            accessibilityLabel={isRight ? `${text}, bonne réponse` : isMistake ? `${text}, ta réponse, fausse` : text}
            style={[s.choice, picked === index && s.picked, isRight && s.right, isMistake && s.mistake]}>
            <Text style={s.choiceText}>{text}</Text>
            {isRight ? <Ionicons name="checkmark-circle" size={22} color={colors.good} /> : null}
            {isMistake ? <Ionicons name="close-circle" size={22} color={colors.bad} /> : null}
          </Pressable>
        );
      })}
    </>
  );
}

function Recap({ result }: { result: Reveal & { is_correct: boolean } }) {
  return (
    <>
      <Text style={s.recapTitle}>{result.question}</Text>
      <Text style={s.recapText}>Réponse : {result.correct_answer}</Text>
      {!result.is_correct ? <Text style={s.recapText}>Toi : {result.your_answer ?? 'pas de réponse'}</Text> : null}
    </>
  );
}

export const quizGame: Game = {
  name: 'Quiz',
  rules: (total, seconds) => `${total} questions sur le cinéma et les séries, ${seconds} secondes chacune.`,
  Board,
  Recap,
};

const s = StyleSheet.create({
  question: { color: colors.text, fontSize: 22, lineHeight: 30, fontWeight: '800', marginVertical: 20 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 14, paddingHorizontal: 18, marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  picked: { borderColor: colors.accent },
  right: { borderColor: colors.good },
  mistake: { borderColor: colors.bad },
  choiceText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  recapTitle: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '700' },
  recapText: { color: colors.muted, fontSize: 15, lineHeight: 22 },
});
