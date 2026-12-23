# TV Watch Party

@AGENTS.md

## Le projet

Application mobile Expo / React Native, avec Supabase (région Francfort) et RevenueCat plus tard.

- Suivi de films et séries
- Réseau social
- Quiz quotidiens et défis entre amis
- Abonnements : Free / Plus (0,99 €) / Premium (1,99 €)

## État annoncé au départ

- Authentification
- 5 onglets : Accueil, Découvrir, Jouer, Communauté, Profil
- Connexion quotidienne avec série et XP
- Schéma SQL installé, avec sécurité par ligne (RLS) sur toutes les tables
- Code sur GitHub (dépôt privé)

## Règles à respecter dans tout le projet

### Sécurité maximale

- Aucune clé secrète dans le code ni dans Git.
- RLS activée sur chaque table.
- Calculs sensibles (XP, scores, droits d'abonnement) uniquement côté serveur.

### Façon de travailler

- L'utilisateur est débutant : expliquer en français simple, une étape à la fois.
- Demander avant toute action risquée.
- Faire un commit Git après chaque étape terminée.
- Ne jamais faire de `git add` sur le fichier `.env`.

### Base de données

- Le schéma évolue par fichiers SQL numérotés dans `supabase/migrations`.
- Ne jamais modifier un fichier déjà appliqué : en créer un nouveau.
- Fichiers déjà appliqués dans Supabase, à ne jamais modifier :
  - `01_schema_fondations.sql`
  - `02_corrections_fondations.sql` (appliqué le 23/12/2026, les trois contrôles affichent OK)
  - `03_catalogue_serveur.sql` (appliqué le 23/12/2026)
  - `04_episodes.sql` (appliqué le 23/12/2026, les quatre contrôles affichent OK)
  - `05_commentaires.sql` (appliqué, confirmé le 24/12/2026, les six contrôles affichent OK)
  - `06_reponses.sql` (appliqué le 24/12/2026, testé sur téléphone). Ne plus relancer le 05 : il remettrait ses anciennes règles.
- Prochain fichier à créer : `07_...sql`.
- Toute nouvelle fonction SQL : `search_path` fixe, droits retirés à `public` et `anon`, puis accordés seulement si besoin à `authenticated`.

### Catalogue TMDB

- Fonction serveur `supabase/functions/catalog`, déployée dans Supabase. Après une modification, il faut la redéployer.
- Le jeton TMDB est dans les secrets Supabase (`TMDB_READ_TOKEN`), jamais dans l'app, `.env` ou Git.
- Usage commercial de TMDB : accord écrit nécessaire avant le lancement (sales@themoviedb.org).
- À faire avant le lancement : limiter le nombre de recherches par utilisateur.

### Épisodes et commentaires (choix validés)

- Film : une seule note et une seule discussion. Série : une note et une discussion par épisode.
- Les commentaires sont verrouillés tant que l'épisode n'est pas marqué comme vu : l'app affiche leur nombre et un faux texte flouté. Le serveur n'envoie pas les vrais textes avant.
- Pas de case « contient un spoil » : on signale, avec un motif à choisir (spoil d'un autre épisode, harcèlement, haine, spam, contenu illégal, autre avec précision).
- Un commentaire est visible par tous ceux qui ont vu l'épisode, même si le profil de l'auteur est privé.
- Réponses : un seul niveau. Supprimer ou masquer un commentaire emporte ses réponses. Tri « Populaires » (réactions + réponses) ou « Récents », fait par la base.
- Limites dans la base : 5 commentaires par minute, 60 par heure, 30 réactions par minute.

### Découvrir (choix validés)

- Filtres : type, tri (Populaires, Nouveautés, Mieux notés, Bientôt) et genre. Les clés sont écrites à deux endroits, à garder identiques : `lib/discoverFilters.ts` et `supabase/functions/catalog`.
- Historique de recherche : gardé sur le téléphone seulement, 10 recherches au maximum, séparé par compte.

### En pause

- GIF dans les commentaires : mis de côté par l'utilisateur le 24/12/2026. KLIPY interdit de passer par notre serveur sans accord écrit. Ne pas commencer sans nouvelle demande.

## Vérification

- Contrôle TypeScript : `npx tsc --noEmit`
- Tests de sécurité de la base (base temporaire, jamais la vraie) : `npm run test:db`
