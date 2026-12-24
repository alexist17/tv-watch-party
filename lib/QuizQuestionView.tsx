import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LoadError } from './LoadError';
import { ProgressBar } from './ProgressBar';
import { sendAnswer, type QuizQuestion, type QuizResult } from './quiz';
import { colors } from './theme';

const GOOD = '#3ecf8e';
const BAD = '#ff6b6b';

// Une question. L'écran en crée une nouvelle à chaque fois (voir "key" dans quiz.tsx).
export function QuizQuestionView({ question, onNext }: { question: QuizQuestion; onNext: () => void }) {
  // Le serveur donne le temps qui reste. C'est lui qui a le dernier mot sur les retards.
  const [deadline] = useState(() => Date.now() + question.seconds_left * 1000);
  const [left, setLeft] = useState(question.seconds_left);
  // undefined = pas encore répondu, null = temps écoulé
  const [picked, setPicked] = useState<number | null | undefined>(undefined);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(choice: number | null) {
    setPicked(choice);
    setError(null);
    try {
      setResult(await sendAnswer(question, choice));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const waiting = picked === undefined;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, (deadline - Date.now()) / 1000);
      setLeft(seconds);
      if (seconds === 0) submit(null);
    }, 200);
    return () => clearInterval(timer);
  }, [waiting, deadline]);

  return (
    <>
      <View style={s.header}>
        <Text style={s.count}>Question {question.position} sur {question.total}</Text>
        <Text style={[s.time, left <= 5 && s.urgent]} accessibilityLabel={`${Math.ceil(left)} secondes restantes`}>
          {Math.ceil(left)} s
        </Text>
      </View>
      <ProgressBar percent={Math.round((left / question.seconds_total) * 100)} label="Temps restant" />
      <Text style={s.question}>{question.question}</Text>

      {question.choices.map((text, index) => {
        const isRight = result?.correct_choice === index;
        const isMistake = !!result && result.choice === index && !isRight;
        return (
          <Pressable key={index} accessibilityRole="button" disabled={!waiting} onPress={() => submit(index)}
            accessibilityLabel={isRight ? `${text}, bonne réponse` : isMistake ? `${text}, votre réponse, fausse` : text}
            style={[s.choice, picked === index && s.picked, isRight && s.right, isMistake && s.mistake]}>
            <Text style={s.choiceText}>{text}</Text>
            {isRight ? <Ionicons name="checkmark-circle" size={22} color={GOOD} /> : null}
            {isMistake ? <Ionicons name="close-circle" size={22} color={BAD} /> : null}
          </Pressable>
        );
      })}

      {error ? (
        <LoadError message={error} onRetry={() => submit(picked ?? null)} />
      ) : result ? (
        <View style={s.card}>
          <Text style={[s.verdict, { color: result.is_correct ? GOOD : BAD }]}>
            {result.is_correct ? `Bonne réponse ! +${result.xp_gained} XP` : result.is_late ? 'Temps écoulé' : 'Raté !'}
          </Text>
          {result.explanation ? <Text style={s.explanation}>{result.explanation}</Text> : null}
          <Pressable style={s.button} accessibilityRole="button" onPress={onNext}>
            <Text style={s.buttonText}>{result.finished ? 'Voir mon score' : 'Question suivante'}</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  count: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  time: { color: colors.text, fontSize: 18, fontWeight: '800' },
  urgent: { color: BAD },
  question: { color: colors.text, fontSize: 22, lineHeight: 30, fontWeight: '800', marginVertical: 20 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 14, paddingHorizontal: 18, marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  picked: { borderColor: colors.accent },
  right: { borderColor: GOOD },
  mistake: { borderColor: BAD },
  choiceText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginTop: 6 },
  verdict: { fontSize: 18, fontWeight: '800' },
  explanation: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 8 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 16 },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
