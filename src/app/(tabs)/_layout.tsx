import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { colors } from '../../../lib/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Accueil', tabBarIcon: ({ color, size }) => <Ionicons name="home" size={size} color={color as string} /> }} />
      <Tabs.Screen name="discover" options={{ title: 'Découvrir', tabBarIcon: ({ color, size }) => <Ionicons name="compass" size={size} color={color as string} /> }} />
      <Tabs.Screen name="play" options={{ title: 'Jouer', tabBarIcon: ({ color, size }) => <Ionicons name="game-controller" size={size} color={color as string} /> }} />
      <Tabs.Screen name="community" options={{ title: 'Communauté', tabBarIcon: ({ color, size }) => <Ionicons name="people" size={size} color={color as string} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profil', tabBarIcon: ({ color, size }) => <Ionicons name="person" size={size} color={color as string} /> }} />
    </Tabs>
  );
}