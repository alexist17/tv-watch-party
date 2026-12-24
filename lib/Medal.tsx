import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

// ===== RÉGLAGE =====
// De combien la médaille dépasse du coin supérieur gauche de l'affiche, en
// points. Plus grand = elle sort plus. La rangée garde la place toute seule.
// À gauche, rester sous 12 : c'est l'espace entre deux affiches.
export const MEDAL_OVERHANG = { left: 9, top: 11 };

export const INK = '#14152a';

// Or, argent, bronze : la même médaille, seules les couleurs changent.
// edge = contour, metal = bord, light = reflet, face = centre, sous le chiffre.
const MEDALS = [
  { edge: '#7a5200', metal: '#e0a21a', light: '#fff0b3', face: '#ffd55e' },
  { edge: '#4f5866', metal: '#9ba7b8', light: '#ffffff', face: '#dfe5ee' },
  { edge: '#5a2f10', metal: '#b0662f', light: '#ffd9b8', face: '#eba874' },
];
export const MEDAL_COUNT = MEDALS.length;

const DISC = 32; // largeur de la médaille

// Une médaille avec son ruban, dessinée ici : aucune image. "rank" va de 1 à 3.
// Le chiffre foncé sur métal clair se lit sur toute affiche et dans tout thème.
export function Medal({ rank }: { rank: number }) {
  const { edge, metal, light, face } = MEDALS[rank - 1];
  return (
    <View style={s.medal}>
      <View style={[s.ribbon, s.left]}><View style={s.fold} /></View>
      <View style={[s.ribbon, s.right]}><View style={s.fold} /></View>
      {/* Le relief : une ombre dessous, un bord éclairé en haut, un centre creusé. */}
      <View style={[s.disc, { backgroundColor: metal, borderColor: edge }]}>
        <View style={[s.shine, { borderTopColor: light }]} />
        <View style={[s.face, { backgroundColor: face, borderTopColor: edge, borderBottomColor: light }]}>
          <Text style={s.number} allowFontScaling={false}>{rank}</Text>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  medal: { width: DISC, height: DISC + 11 },
  ribbon: {
    position: 'absolute', top: 0, width: 11, height: 20, alignItems: 'center',
    backgroundColor: colors.accent, borderWidth: 1, borderColor: INK, boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.35)',
  },
  fold: { width: 3, height: '100%', backgroundColor: 'rgba(255, 255, 255, 0.35)' },
  left: { left: 5, transform: [{ rotate: '-20deg' }] },
  right: { right: 5, transform: [{ rotate: '20deg' }] },
  disc: {
    position: 'absolute', bottom: 0, width: DISC, height: DISC, borderRadius: DISC / 2, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center', boxShadow: '0px 3px 6px rgba(0, 0, 0, 0.45)',
  },
  // Un arc clair sur le haut du bord, comme une lumière venant du dessus.
  shine: {
    position: 'absolute', width: DISC - 5, height: DISC - 5, borderRadius: DISC / 2, borderWidth: 1.5,
    borderColor: 'transparent',
  },
  face: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: 'transparent',
    alignItems: 'center', justifyContent: 'center',
  },
  number: { color: INK, fontSize: 16, lineHeight: 20, fontWeight: '900', textAlign: 'center' },
});
