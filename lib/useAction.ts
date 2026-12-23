import { useState } from 'react';
import { Alert } from 'react-native';

// Lance une action, bloque les boutons pendant ce temps et affiche l'erreur s'il y en a une.
export function useAction() {
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert('Oups', (e as Error).message);
    }
    setBusy(false);
  }
  return { busy, run };
}
