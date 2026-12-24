import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

// Contour foncé et métal clair : la médaille se lit sur une affiche claire ou
// foncée, dans un thème sombre comme dans un thème clair.
export const INK = '#14152a';

// La forme change aussi, pour ne pas dépendre de la couleur : l'or a 12 pointes,
// l'argent en a 8, le bronze est rond. "turns" = les carrés superposés.
const MEDALS = [
  { metal: '#e9ad1f', face: '#ffe08a', turns: [0, 30, 60] },
  { metal: '#a9b3c2', face: '#eef2f7', turns: [0, 45] },
  { metal: '#b8703a', face: '#f0b585', turns: [] },
];
export const MEDAL_COUNT = MEDALS.length;

const DISC = 32; // largeur de la médaille, contour compris

// Une médaille avec son ruban, dessinée ici : aucune image. "rank" va de 1 à 3.
export function Medal({ rank }: { rank: number }) {
  const { metal, face, turns } = MEDALS[rank - 1];
  return (
    <View style={s.medal}>
      <View style={[s.ribbon, s.left]} />
      <View style={[s.ribbon, s.right]} />
      <View style={s.disc}>
        <Shape size={DISC} color={INK} turns={turns} />
        <Shape size={DISC - 4} color={metal} turns={turns} />
        <View style={[s.face, { backgroundColor: face }]}>
          <Text style={s.number} allowFontScaling={false}>{rank}</Text>
        </View>
      </View>
    </View>
  );
}

function Shape({ size, color, turns }: { size: number; color: string; turns: number[] }) {
  if (turns.length === 0) {
    return <View style={[s.layer, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]} />;
  }
  const side = size / Math.SQRT2; // les coins du carré touchent le bord du disque
  return turns.map((turn) => (
    <View key={turn} style={[s.layer, { width: side, height: side, borderRadius: 2, backgroundColor: color, transform: [{ rotate: `${turn}deg` }] }]} />
  ));
}

const s = StyleSheet.create({
  medal: { width: DISC, height: DISC + 11 },
  ribbon: { position: 'absolute', top: 0, width: 11, height: 20, backgroundColor: colors.accent, borderWidth: 1.5, borderColor: INK },
  left: { left: 5, transform: [{ rotate: '-20deg' }] },
  right: { right: 5, transform: [{ rotate: '20deg' }] },
  disc: { position: 'absolute', bottom: 0, width: DISC, height: DISC, alignItems: 'center', justifyContent: 'center' },
  layer: { position: 'absolute' },
  face: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  number: { color: INK, fontSize: 15, lineHeight: 19, fontWeight: '900', textAlign: 'center' },
});
