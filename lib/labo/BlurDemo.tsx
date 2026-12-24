import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ProgressBar } from '../ProgressBar';
import { colors } from '../theme';
import {
  drawGame, LEVELS, levelAt, MAX_MISTAKES, PENALTY_SECONDS, pointsFor, ROUNDS, SECONDS, SUBJECTS,
  type BlurRound, type Subject,
} from './blurGame';
import { IMAGES } from './images';

// DÉMO du jeu « Image floue », visible en développement seulement (voir play.tsx).
//
// Le flou fait sur le téléphone n'est PAS protégé contre la triche : les cinq
// versions de l'image, la solution et le score sont déjà dans l'app. Ne jamais
// réutiliser ce fichier tel quel pour un jeu classé.
//
// Rien n'est enregistré : ni base, ni réseau, ni XP.

type Outcome = { points: number; reason: 'juste' | 'erreurs' | 'temps' };

function RoundScreen({ round, number, onDone }: { round: BlurRound; number: number; onDone: (points: number) => void }) {
  const [loaded, setLoaded] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0); // temps réel, en secondes
  const [mistakes, setMistakes] = useState<Subject[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [sharpness] = useState(() => new Animated.Value(0));

  const penalty = mistakes.length * PENALTY_SECONDS;
  const left = Math.max(0, SECONDS - elapsed - penalty);
  const level = outcome ? LEVELS - 1 : levelAt(elapsed);

  // Le chronomètre attend que les cinq versions de l'image soient prêtes.
  useEffect(() => {
    if (loaded >= LEVELS) setStartedAt((current) => current ?? Date.now());
  }, [loaded]);

  useEffect(() => {
    if (startedAt === null || outcome) return;
    const timer = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setElapsed(seconds);
      if (seconds + penalty >= SECONDS) setOutcome({ points: 0, reason: 'temps' });
    }, 100);
    return () => clearInterval(timer);
  }, [startedAt, outcome, penalty]);

  // Fondu doux d'un niveau de netteté au suivant.
  useEffect(() => {
    Animated.timing(sharpness, { toValue: level, duration: 700, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [level, sharpness]);

  function pick(subject: Subject) {
    if (startedAt === null || outcome) return;
    if (subject === round.answer) {
      const points = pointsFor((Date.now() - startedAt) / 1000 + penalty);
      setOutcome({ points, reason: points ? 'juste' : 'temps' });
      return;
    }
    const wrong = [...mistakes, subject];
    setMistakes(wrong);
    if (wrong.length >= MAX_MISTAKES) setOutcome({ points: 0, reason: 'erreurs' });
  }

  return (
    <>
      <View style={s.row}>
        <Text style={s.count}>Image {number} sur {ROUNDS}</Text>
        <Text style={[s.time, left <= 5 && s.urgent]} accessibilityLabel={`${Math.ceil(left)} secondes restantes`}>
          {Math.ceil(left)} s
        </Text>
      </View>
      <ProgressBar percent={Math.round((left / SECONDS) * 100)} label="Temps restant" />

      <View style={s.picture} accessible accessibilityRole="image"
        accessibilityLabel={outcome ? SUBJECTS[round.answer] : `Image floue, netteté ${level + 1} sur ${LEVELS}`}>
        {IMAGES[round.answer].map((source, index) => (
          <Animated.View key={index} style={[StyleSheet.absoluteFill, {
            opacity: index === 0 ? 1 : sharpness.interpolate({ inputRange: [index - 1, index], outputRange: [0, 1], extrapolate: 'clamp' }),
          }]}>
            <Image source={source} style={s.fill} contentFit="cover" onLoadEnd={() => setLoaded((count) => count + 1)} />
          </Animated.View>
        ))}
      </View>

      <Text style={s.hint} accessibilityLiveRegion="polite">
        {outcome ? ' ' : mistakes.length
          ? `Raté, +${PENALTY_SECONDS} s ! Dernière chance.`
          : 'Qu’est-ce que c’est ?'}
      </Text>

      <View style={s.choices}>
        {round.choices.map((subject) => {
          const isWrong = mistakes.includes(subject);
          const isRight = !!outcome && subject === round.answer;
          return (
            <Pressable key={subject} accessibilityRole="button" disabled={isWrong || !!outcome} onPress={() => pick(subject)}
              accessibilityLabel={isRight ? `${SUBJECTS[subject]}, bonne réponse` : isWrong ? `${SUBJECTS[subject]}, faux` : SUBJECTS[subject]}
              style={({ pressed }) => [s.choice, pressed && s.pressed, isWrong && s.wrong, isRight && s.right]}>
              <Text style={[s.choiceText, isWrong && s.wrongText]}>{SUBJECTS[subject]}</Text>
              {isRight ? <Ionicons name="checkmark-circle" size={20} color={colors.good} /> : null}
              {isWrong ? <Ionicons name="close-circle" size={20} color={colors.bad} /> : null}
            </Pressable>
          );
        })}
      </View>

      {outcome ? (
        <View style={s.card}>
          <Text style={[s.verdict, { color: outcome.reason === 'juste' ? colors.good : colors.bad }]}>
            {outcome.reason === 'juste' ? 'Bien vu !' : outcome.reason === 'temps' ? 'Temps écoulé' : 'Deux erreurs !'}
          </Text>
          <Text style={s.text}>
            {outcome.points ? `+${outcome.points} points` : `0 point. C’était : ${SUBJECTS[round.answer].toLowerCase()}.`}
          </Text>
          <Pressable style={s.button} accessibilityRole="button" onPress={() => onDone(outcome.points)}>
            <Text style={s.buttonText}>{number === ROUNDS ? 'Voir mon score' : 'Continuer'}</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

function Demo({ onClose }: { onClose: () => void }) {
  const [game, setGame] = useState<BlurRound[] | null>(null); // null = écran des règles
  const [points, setPoints] = useState<number[]>([]);

  function play() {
    setGame(drawGame(game ?? []));
    setPoints([]);
  }

  const round = game?.[points.length];
  return (
    <SafeAreaView style={s.container}>
      <View style={s.top}>
        <Text style={s.badge}>LABO · DÉMO</Text>
        <Pressable style={s.close} accessibilityRole="button" accessibilityLabel="Fermer la démo" onPress={onClose}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        {!game ? (
          <>
            <Text style={s.title}>Image floue</Text>
            <Text style={s.text}>
              {`Une image très floue se précise peu à peu. Trouve ce que c’est le plus vite possible.\n\n• ${ROUNDS} images, ${SECONDS} secondes chacune\n• Une erreur : ${PENALTY_SECONDS} secondes de pénalité\n• Deux erreurs : 0 point pour l’image\n• Score sur 1000`}
            </Text>
            <Text style={s.note}>
              Démo : images dessinées pour l’essai, aucun XP, rien n’est enregistré. Le flou est fait sur ton téléphone, il n’est donc pas protégé contre la triche.
            </Text>
            <Pressable style={s.button} accessibilityRole="button" onPress={play}>
              <Text style={s.buttonText}>Commencer</Text>
            </Pressable>
          </>
        ) : round ? (
          <RoundScreen key={round.answer} round={round} number={points.length + 1}
            onDone={(earned) => setPoints([...points, earned])} />
        ) : (
          <>
            <View style={s.score}>
              <Text style={s.total}>{points.reduce((sum, value) => sum + value, 0)}</Text>
              <Text style={s.text}>points sur 1000</Text>
              <Text style={s.found}>{points.filter(Boolean).length}/{ROUNDS} images trouvées</Text>
            </View>
            {game.map(({ answer }, index) => (
              <View key={answer} style={[s.card, s.recap]}>
                <Image source={IMAGES[answer][LEVELS - 1]} style={s.thumb} contentFit="cover" />
                <Text style={s.recapText}>{SUBJECTS[answer]}</Text>
                <Text style={[s.recapPoints, { color: points[index] ? colors.good : colors.bad }]}>{points[index]}</Text>
              </View>
            ))}
            <Pressable style={s.button} accessibilityRole="button" onPress={play}>
              <Text style={s.buttonText}>Rejouer</Text>
            </Pressable>
            <Pressable style={[s.button, s.secondary]} accessibilityRole="button" onPress={onClose}>
              <Text style={s.buttonText}>Quitter</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// Le bloc de l'onglet Jouer, et la démo en plein écran.
export function LaboCard() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <View style={[s.card, s.labo]}>
      <Text style={s.laboTitle}>Labo (démo)</Text>
      <Text style={s.text}>Image floue : un essai de jeu, visible seulement en développement. Aucun XP.</Text>
      <Pressable style={[s.button, s.secondary]} accessibilityRole="button" onPress={() => setOpen(true)}>
        <Text style={s.buttonText}>Essayer « Image floue »</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={close}>
        <SafeAreaProvider><Demo onClose={close} /></SafeAreaProvider>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  badge: { color: colors.muted, fontSize: 13, fontWeight: '800', letterSpacing: 1 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: -11 },
  content: { padding: 20, paddingTop: 8, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800', marginBottom: 12 },
  text: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 20, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  count: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  time: { color: colors.text, fontSize: 18, fontWeight: '800' },
  urgent: { color: colors.bad },
  picture: { aspectRatio: 1.6, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.card, marginTop: 14 },
  fill: { width: '100%', height: '100%' },
  hint: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center', marginVertical: 14 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  choice: { width: '48%', minHeight: 58, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  pressed: { borderColor: colors.accent },
  wrong: { opacity: 0.55, borderColor: colors.bad },
  right: { borderColor: colors.good },
  choiceText: { flexShrink: 1, color: colors.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  wrongText: { textDecorationLine: 'line-through' },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: colors.border, marginTop: 16 },
  verdict: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  button: { backgroundColor: colors.accent, borderRadius: 14, minHeight: 54, padding: 16, alignItems: 'center', marginTop: 16 },
  secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.accent },
  buttonText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  score: { alignItems: 'center', gap: 4, marginVertical: 12 },
  total: { color: colors.text, fontSize: 56, fontWeight: '900' },
  found: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 6 },
  recap: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, marginTop: 10 },
  thumb: { width: 72, height: 45, borderRadius: 8 },
  recapText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  recapPoints: { fontSize: 16, fontWeight: '800' },
  labo: { borderStyle: 'dashed' },
  laboTitle: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 8 },
});
