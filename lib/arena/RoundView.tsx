import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ProgressBar } from '../ProgressBar';
import { colors } from '../theme';
import { ArenaError, sendAnswer, type RoundStep } from './api';
import { ArenaProblem } from './ArenaProblem';
import type { Game } from './games';

// Une manche de n'importe quel jeu : chronomètre, envoi, résultat.
// L'écran en crée une nouvelle à chaque fois (voir "key" dans challenge.tsx).
export function RoundView({ game, round, onNext }: { game: Game; round: RoundStep; onNext: () => void }) {
  // Le serveur donne le temps qui reste. C'est lui qui a le dernier mot sur les retards.
  const [deadline] = useState(() => Date.now() + round.seconds_left * 1000);
  const [left, setLeft] = useState(round.seconds_left);
  // undefined = pas encore répondu, null = temps écoulé
  const [response, setResponse] = useState<object | null | undefined>(undefined);
  const [result, setResult] = useState<Awaited<ReturnType<typeof sendAnswer>> | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(answer: object | null) {
    setResponse(answer);
    setError(null);
    setNotice(null);
    try {
      setResult(await sendAnswer(round, answer));
    } catch (e) {
      // Réponse mal comprise : rien n'est enregistré, le joueur choisit à nouveau
      // dans le temps qui lui reste.
      if (e instanceof ArenaError && e.status === 'invalid') {
        setNotice(e.message);
        setResponse(undefined);
      } else {
        setError(e as Error);
      }
    }
  }

  const waiting = response === undefined;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, (deadline - Date.now()) / 1000);
      setLeft(seconds);
      if (seconds === 0) submit(null);
    }, 200);
    return () => clearInterval(timer);
  }, [waiting, deadline]);

  const explanation = (result?.reveal as { explanation?: string | null } | undefined)?.explanation;

  return (
    <>
      <View style={s.header}>
        <Text style={s.count}>{game.name} · {round.position} sur {round.total}</Text>
        <Text style={[s.time, left <= 5 && s.urgent]} accessibilityLabel={`${Math.ceil(left)} secondes restantes`}>
          {Math.ceil(left)} s
        </Text>
      </View>
      <ProgressBar percent={Math.round((left / round.seconds_total) * 100)} label="Temps restant" />

      <game.Board view={round.view} response={response ?? null} reveal={result?.reveal ?? null}
        disabled={!waiting} onAnswer={submit} />

      {notice ? <Text style={s.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {error ? (
        <ArenaProblem error={error} onRetry={() => submit(response ?? null)} />
      ) : result ? (
        <View style={s.card}>
          <Text style={[s.verdict, { color: result.is_correct ? colors.good : colors.bad }]}>
            {result.is_correct ? 'Bonne réponse !' : result.is_late ? 'Temps écoulé' : 'Raté !'}
          </Text>
          {result.status === 'already_answered' ? (
            <Text style={s.explanation}>Cette manche était déjà jouée : ta première réponse a été gardée.</Text>
          ) : null}
          {result.points > 0 ? (
            <Text style={s.points}>
              +{result.points} points{result.xp_gained > 0 ? ` · +${result.xp_gained} XP` : ''}
            </Text>
          ) : null}
          {explanation ? <Text style={s.explanation}>{explanation}</Text> : null}
          <Pressable style={s.button} accessibilityRole="button" onPress={onNext}>
            <Text style={s.buttonText}>{result.finished ? 'Voir mon score' : 'Continuer'}</Text>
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
  urgent: { color: colors.bad },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginTop: 6 },
  notice: { color: colors.text, fontSize: 15, lineHeight: 22, textAlign: 'center', marginVertical: 6 },
  verdict: { fontSize: 18, fontWeight: '800' },
  points: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 4 },
  explanation: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 8 },
  button: { backgroundColor: colors.accent, borderRadius: 14, padding: 16, alignItems: 'center', marginTop: 16 },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
});
