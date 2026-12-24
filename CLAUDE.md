# TV Watch Party

@AGENTS.md

## Le projet

Application mobile Expo / React Native, avec Supabase (région Francfort) et RevenueCat plus tard.

- Suivi de films et séries
- Réseau social
- Quiz quotidiens et défis entre amis
- Abonnements : Free / Plus (0,99 €) / Premium (1,99 €)

## État actuel (24/12/2026)

En place :

- Authentification, 5 onglets, connexion quotidienne avec série et XP
- Accueil : section « Reprendre » avec le prochain épisode
- Découvrir : catalogue TMDB, recherche, filtres, historique de recherche
- Fiches films et séries, saisons, épisodes, notes, progression en pourcentage
- Discussions par film et par épisode : commentaires, réponses, réactions, tri, signalement, blocage
- Jouer : quiz du jour, affiché « Défi du jour » (testé sur téléphone par l'utilisateur)
- Profil : premières stats, « Ma liste » (4 statuts), « Mon historique » ; aperçu sur l'Accueil (testé sur téléphone)
- Base : fichiers SQL 01 à 09, 09b à 09i appliqués, tous les contrôles affichent OK. RLS sur toutes les tables
- Compte : pseudo et suppression de compte testés sur téléphone par l'utilisateur (`delete-account` déployée)
- Fonction serveur `catalog` déployée le 24/12/2026 (fiche acteur + tendances), avec « Verify JWT » activé. Connexions anonymes désactivées
- Code sur GitHub (dépôt privé)

## Reste à faire

Prochaines étapes proposées (montrer le plan avant de coder) :

1. Profils et amis : pseudo, bio, page de profil, recherche de personnes, suivre
2. Fil d'activité dans Communauté
3. XP et badges, calculés côté serveur
4. Jouer : un format de défi différent chaque jour (plan à valider), puis les défis entre amis
5. Abonnements avec RevenueCat

Obligatoire avant le lancement public :

- Licence commerciale TMDB (sales@themoviedb.org), avec un accord écrit pour « Pour toi » et pour toute IA future : leurs conditions interdisent d'utiliser leurs données avec une application d'IA
- Rafraîchir ou effacer les données TMDB de plus de 6 mois (`titles`, `episodes`, `people`). Seul `catalog_cache` se nettoie tout seul (09g). Tâche à coder, SQL à relire
- Mot de passe oublié : écrans codés (`forgot.tsx`, `lib/passwordReset.ts`), réglages d'e-mails à faire par l'utilisateur (`docs/reglages_emails.md`)
- Suppression d'un compte sans mot de passe (Apple, Google)
- Politique de confidentialité. Y écrire que TMDB voit l'adresse IP du téléphone, car les affiches se chargent directement depuis ses serveurs
- Environ 300 questions de quiz validées (30 jours sans répétition, à 10 par jour)

Obligatoire avant le lancement américain :

- Le jour du défi et de la série suit l'heure de Paris à partir du 09j, calculé seulement dans `arena_day()`. À rendre dépendant du fuseau de la ligue ou du joueur.

En pause :

- GIF dans les commentaires : mis de côté par l'utilisateur le 24/12/2026. KLIPY interdit de passer par notre serveur sans accord écrit. Ne pas commencer sans nouvelle demande.

## Règles à respecter dans tout le projet

### Sécurité maximale

- Aucune clé secrète dans le code ni dans Git.
- RLS activée sur chaque table.
- Calculs sensibles (XP, scores, droits d'abonnement) uniquement côté serveur.

### Façon de travailler

- L'app tutoie l'utilisateur partout.
- L'utilisateur est débutant : expliquer en français simple, une étape à la fois.
- Demander avant toute action risquée.
- Faire un commit Git après chaque étape terminée.
- Ne jamais faire de `git add` sur le fichier `.env`.

### Base de données

- Le schéma évolue par fichiers SQL numérotés dans `supabase/migrations`.
- Ne jamais modifier un fichier déjà appliqué : en créer un nouveau.
- Fichiers déjà appliqués dans Supabase, tous les contrôles affichent OK. À ne jamais modifier :
  - `01_schema_fondations.sql`
  - `02_corrections_fondations.sql`
  - `03_catalogue_serveur.sql`
  - `04_episodes.sql`
  - `05_commentaires.sql` (ne plus le relancer : il remettrait ses anciennes règles, remplacées par le 06)
  - `06_reponses.sql`
  - `07_quiz_du_jour.sql` (l'utilisateur confirme que le quiz marche). Ne plus le relancer après le 08 : il rouvrirait l'ancien quiz.
  - `08_moteur_defis.sql` (confirmé par l'utilisateur). Ne plus le relancer après le 09 : il remettrait l'ancien tirage du quiz.
  - `09_quiz_dix_questions.sql` (confirmé par l'utilisateur, 8 OK)
  - `09b_confidentialite.sql`, `09d_badges.sql`, `09e_limite_badges.sql` (confirmés par l'utilisateur).
  - `09f_cache_catalogue.sql`, `09c_acteurs.sql`, `09g_limite_catalogue.sql`, `09h_paliers.sql` (confirmés par l'utilisateur : 3, 8, 7 et 10 OK). Ne plus jamais relancer 09c, 09d, 09e.
- **L'ordre de lancement et ce qu'il ne faut jamais relancer : `supabase/README_ordre_de_lancement.md`.** À mettre à jour à chaque nouveau fichier ou lancement, avec `supabase/tests/migrations.mjs`.
- `09i_compte.sql` (confirmé par l'utilisateur, 9 OK). Ne plus le relancer après le 09j.
- Écrits et testés, PAS ENCORE lancés, à relire par l'utilisateur, dans cet ordre : `09ia_corrections_compte.sql` (4 OK), `09j_ligues.sql` (8 OK), `09k_parcours.sql` (6 OK, puis redéployer `catalog` aussitôt), `content/parcours_marvel_01.sql` (brouillons).
- Photo de profil : seulement une clé de la table `avatars` (vide), jamais un lien. Le jour où les gens envoient des photos, `delete-account` doit d'abord effacer leurs fichiers.
- `10_frise.sql` : écrit et testé, PAS ENCORE appliqué. À lancer après le 09j, quand ses écrans seront prêts dans l'app.
- Prochain fichier à créer ensuite : `11_...sql`.
- Toute nouvelle fonction SQL : `search_path` fixe, droits retirés à `public` et `anon`, puis accordés seulement si besoin à `authenticated`.

### Catalogue TMDB

- Fonction serveur `supabase/functions/catalog`, déployée dans Supabase avec « Verify JWT » activé (à laisser activé). Après une modification, l'utilisateur la relit et la redéploie lui-même (`npx supabase functions deploy catalog --remote=<projet> --use-api`, jamais avec `--no-verify-jwt`). Grouper les changements : un seul redéploiement pour les tranches d'années, la limite, les genres et « Pour toi ».
- Limites (09g) : table `catalog_limits`, réglable à la main. Si le compteur est en panne, `catalog` refuse. Les rangées en cache ne comptent pas.
- `catalog` avec « Pour toi » : redéployée et testée sur téléphone par l'utilisateur. Prochaine version ÉCRITE et testée, pas encore déployée : `year` retiré, limite de « Pour toi » comptée une fois avant de lire mes notes (5 appels réservés), table `person_titles`, action `journey`. Les écrans des Parcours restent à faire. Le fil d'activité n'utilise pas les résumés avant.
- « Pour toi » élargi (validé) : 5 points de départ au maximum, dans l'ordre : titres notés 8 ou plus, 2 acteurs préférés, titres vus sans note (série : 3 épisodes vus). Jamais une série abandonnée ou mal notée.
- Le jeton TMDB est dans les secrets Supabase (`TMDB_READ_TOKEN`), jamais dans l'app, `.env` ou Git.

### Épisodes et commentaires (choix validés)

- Film : une seule note et une seule discussion. Série : une note et une discussion par épisode.
- Les commentaires sont verrouillés tant que l'épisode n'est pas marqué comme vu : l'app affiche leur nombre et un faux texte flouté. Le serveur n'envoie pas les vrais textes avant.
- Pas de case « contient un spoil » : on signale, avec un motif à choisir (spoil d'un autre épisode, harcèlement, haine, spam, contenu illégal, autre avec précision).
- Un commentaire est visible par tous ceux qui ont vu l'épisode, même si le profil de l'auteur est privé.
- Réponses : un seul niveau. Supprimer ou masquer un commentaire emporte ses réponses. Tri « Populaires » (réactions + réponses) ou « Récents », fait par la base.
- Limites dans la base : 5 commentaires par minute, 60 par heure, 30 réactions par minute.

### Découvrir (choix validés)

- Écran : recherche + bouton « Filtres » (feuille), rangée « Populaire cette semaine » (10 titres, médailles), puis rangées Films, Séries, Animés, Documentaires. Un type choisi = grille. Un filtre actif cache le classement (TMDB ne filtre pas ses tendances).
- Filtres : type, tri, genre, année (sept tranches, dates décidées par le serveur), note minimale (« d'après les spectateurs de TMDB »), langue. Les clés sont écrites à deux endroits, à garder identiques : `lib/discoverFilters.ts` et `supabase/functions/catalog`.
- Animés (animation + pays d'origine Japon) et documentaires (genre TMDB) : des approximations.
- Recherche filtrée : TMDB ne sait pas le faire, `catalog` trie 3 pages à la fois. Le tri ne s'applique pas à une recherche.
- Pas d'aperçu des tendances sur l'Accueil pour l'instant. Gratuit, sans pub.
- Historique de recherche : gardé sur le téléphone seulement, 10 recherches au maximum, séparé par compte.

### Quiz du jour (choix validés)

- 10 questions par jour après le 09 (5 avant), les mêmes pour tous, 20 secondes chacune (+ 2 s de marge réseau), un seul essai. 25 XP répartis sur les questions, + 5 si tout est juste : 30 XP au maximum.
- Les bonnes réponses ne partent jamais vers l'app avant la réponse du joueur. L'ordre des choix est mélangé par le serveur pour chaque joueur, sans jamais envoyer la place de la bonne réponse.
- Le chronomètre démarre à la première livraison de la question et ne repart jamais.
- Les fonctions du quiz renvoient un `status` au lieu de provoquer une erreur : une erreur annulerait la trace de l'appel refusé (limite : 30 appels par minute).
- **Claude ne passe JAMAIS une question à « validée »** : seul l'utilisateur le fait, après avoir ouvert la source.
- Chaque brouillon a un lien vers une source réellement consultée. Un fait non vérifié ne s'écrit pas. Ni citation, ni affiche, ni spoil.
- Les questions sont dans `supabase/content`, pas dans les migrations. Statuts : brouillon, validée, retirée.
- D'autres formats de jeu et d'autres langues viendront : colonnes `game_type`, `format`, `locale` et `theme_id` déjà prévues. La table `themes` est vide pour l'instant.

### Profil, liste et stats (choix validés)

- Liste, notes, XP, niveau et série de jours : privés par défaut (09b). Réglage `profiles.share_tracking`, coupé par défaut, limité aux personnes qui me suivent. Pas encore d'interrupteur dans l'app : à faire avec les profils et amis.
- Classement futur : une fonction serveur qui n'expose que les joueurs ayant accepté. Ne jamais rouvrir `user_stats`.
- Stats de base gratuites, stats détaillées Premium. Suivi, social et défis de base jamais payants. Aucun bouton payant tant que les abonnements n'existent pas.
- Côté app : `lib/library.ts` ne lit que mes données (filtre `user_id` + RLS).

### Ordre validé

Coupe pour la bêta, validée le 24/12/2026 :

1. « Pour toi », limites, genres et tranches d'années : codés, un seul redéploiement de `catalog` après relecture. SQL 09c, 09g et 09h déjà lancés.
2. Mot de passe oublié, suppression de compte, choix du pseudo (09i).
3. Ligues simples (09j).
4. Parcours (09k), brouillon Marvel prêt dans `supabase/content/parcours_marvel_brouillon.md`, à valider par l'utilisateur : Marvel seul (films du MCU). DC (univers partagé depuis 2013) et Disney (classiques d'animation, sans Pixar) quand l'utilisateur aura validé Marvel. Claude ne valide jamais une liste.
5. La Frise (10), puis 11 images et Image floue, puis les ligues complètes.

« Pour toi » : rangée dans Découvrir, gratuite, sans IA (ne jamais écrire « IA » dans l'app). Recommandations TMDB à partir des titres les mieux notés, avec « parce que tu as aimé X ».

### Compte et ligues simples (compte en place ; ligues : SQL 09j écrit, écrans à faire)

- Pseudo : unique sans tenir compte des majuscules, 3 à 20 caractères (lettres, chiffres, _ et -), mots réservés, filtre d'insultes au serveur, changements limités. Le nom réel n'apparaît jamais dans un classement.
- Mot de passe oublié : code à 6 chiffres par e-mail, même message que le compte existe ou non, limite de débit. Suppression de compte dans l'app : efface toutes les données, avec confirmation.
- Ligue simple : privée, admin, invitation par code ou lien à durée limitée, plafond de membres. Tout le monde joue le défi du jour commun. Saison d'environ 3 semaines, points par place, jours gagnés, graphique, podium, série de la ligue, historique par jour.
- Chat : un chat par JOUR (par jeu), pas un chat par ligue. Messages et scores du jour cachés tant que je n'ai pas joué ce jour-là ; les jours passés restent lisibles.
- Chiffres validés : pseudo tous les 30 jours, 50 acteurs favoris, 20 membres par ligue, 5 ligues par personne, invitation 7 jours, points 100, 85, 70, 55, 40, 30, 20, 10 puis 5 (0 sans jouer), série si au moins 2 membres jouent, messages de 300 caractères sans liens, 5 par minute. Les 2 plus mauvais jours ne comptent pas, avec une explication à l'écran.
- L'admin peut retirer un membre (retour seulement avec une nouvelle invitation) et supprimer la ligue. Compte supprimé : l'admin passe au plus ancien membre, messages supprimés, résultats et podiums anonymisés. Les personnes bloquées ne voient pas leurs messages entre elles. Égalité = même rang, départage au temps. Aucun XP. Jour de la ligue = jour du défi commun (Europe/Paris).
- Chat : rafraîchi toutes les 15 s, seulement s'il est ouvert et l'app au premier plan. 10 appels par minute, 50 nouveaux messages au plus par appel. Messages effacés 30 jours après la fin de la saison, la copie d'un message signalé reste jusqu'au traitement.
- Écrans des ligues : écrire dans l'écran de suppression du compte que les messages partent, que les résultats restent sans nom et que l'admin est remplacé.
- Chat : texte et emojis seulement, signaler, bloquer, suppression par l'admin, filtre, limite de débit.
- Colonne de thème facultative dès maintenant. Classement France/monde : prévu, pas codé, participation volontaire, pseudo seulement.
- L'app n'écrit jamais un score. Pas de rattrapage, pas d'avantage payant. Aucun design, texte, nom ou icône copié d'une autre app.
- Podium en faux 3D, ambiance cinéma. Couleurs provisoires dans un seul fichier.

### Fiche acteur et tendances (codées)

- Fiche acteur : 50 titres par action, 5 actions par heure, aucun XP, un seul résumé d'activité, pas de noms de personnages, attribution TMDB, « Acteur préféré » privé par défaut (table dans le 09c).
- « Populaire cette semaine », dans Découvrir, avec « d'après l'intérêt des utilisateurs de TMDB ». Jamais « les plus regardés ». Médailles 1-2-3 : même forme, seuls la couleur et le chiffre changent, position réglable avec `MEDAL_OVERHANG` dans `lib/Medal.tsx`, texte alternatif, puis numéros jusqu'à 10, cache serveur, aucune pub. La doc TMDB propose jour ou semaine, sans filtre par pays, et ne dit pas si c'est mondial : ne pas l'affirmer.
- Plus tard : « Hype ou déception » (ne pas le dire unique), heures/genres/calendrier, « Ce soir, j'ai 45 minutes », carte de spectateur, collections Oscars et Palme d'or (listes validées à la main), prédictions puis chat.

### Badges (choix validés, fichiers 09d puis 09h)

- Paliers (09h) : `badge_tiers`. Un badge choisit une règle dans une liste fermée, calculée dans `badge_counts`. Jamais de SQL dans une table. L'écran ne montre que les paliers gagnés et le prochain.
- Explorateur : un genre compte à partir de 2 films. Badge caché tant que les anciens titres n'ont pas leurs genres (`titles.genre_ids`). Prophète attend « Hype ou déception ».

- Donnés uniquement par la base (déclencheurs), jamais par l'app. Un badge gagné reste acquis. Aucun XP, aucune notification de culpabilité.
- Les actions groupées (« Tout ajouter à ma wishlist », « Marquer comme vus ») ne comptent ni pour les badges ni pour l'XP : la fonction du 09c doit remplir `watch_entries.bulk_status` avec le statut donné.
- Montrer ses badges aux autres : `profiles.show_badges`, coupé par défaut.
- Badges cosmétiques Plus / Premium : aucun effet sur le jeu, les classements ou l'XP.
- `acteur_favori` et `premier_defi` sont inactifs : à activer, avec leur calcul dans `badge_progress`, quand la fonction existera.

### Ligues (module « arena »)

- Cahier des charges complet : `docs/ARENA_SPEC.md`. Le lire avant tout travail sur les ligues, les défis ou les mini-jeux.
- Catalogue de thèmes : `catalogue-themes.csv`. Ne charger aucun thème sans demande de l'utilisateur.
- Phase 1 validée, une étape à la fois, avec essai sur téléphone entre chaque : 1. moteur de défis (08), puis quiz à 10 questions (09), 2a. La Frise et « Lequel d'abord ? », sans image (10), 2b. images puis « Image floue » (11), 3. ligues (12), 4. saisons (13), 5. classements (14).
- État : étape 1 terminée, 09 appliqué. Étape 2a : base (10) et 38 films en brouillon écrits, écrans de l'app et entraînement à faire.

Décisions prises avec l'utilisateur, en plus du cahier des charges :

- Bêta privée avec 3 thèmes : Marvel, DC, Disney. Marques vérifiées par un juriste avant l'ouverture au public. Aucune marque dans le nom de l'app ni dans les textes des boutiques d'applications.
- Un même format peut revenir deux jours de suite seulement si aucun autre n'est prêt (défi commun et ligues).
- Défi commun : quiz à 10 questions (remplace la décision des 5). Réglages dans `arena_formats` : `daily_rounds` et `repeat_days` (7 jours pour la bêta). S'il manque des questions fraîches, on complète avec les validées les plus anciennes ; sous 10 validées, pas de quiz.
- Ligues : 1 ou 2 tentatives classées ; la 3e (vidéo) plus tard, et gratuite si aucune vidéo n'est disponible ; 5 ligues au maximum par joueur ; les 2 plus mauvais jours d'une saison ne comptent pas ; ligues publiques en phase 2.
- Récompenses de saison : 3 membres ayant joué au moins 7 jours, avec un compte de plus de 7 jours.
- Difficulté = temps par question (25, 20 ou 15 s), pas des questions différentes.
- Un thème sans films à classer (Friends, Prison Break) doit être combiné avec un thème qui en a.
- Pas de « Qui a dit ça ? » (citations) ni de « Qui meurt ? » (spoil).
- Deux membres qui se bloquent : « Joueur masqué », scores conservés. Invitation par code au début.
- `catalogue-themes.csv` : seulement sur le PC de l'utilisateur (dans `.gitignore`). Ne plus jamais l'ajouter à un commit. Années 2020 à ajouter au chargement des thèmes.
- Le jeu ne doit jamais planter quand il manque des questions : écran calme « Pas de défi aujourd'hui, reviens demain ».
- Images (étape 2b, rien n'est codé) : champ optionnel, source + licence + auteur, interrupteur « active », validation par l'utilisateur seulement, stockage privé et liens signés, signalement, Wikimedia Commons au début, ni logo ni affiche officielle, avis juridique avant l'ouverture au public.
- « Image floue » (format `flou`, étape 2b, rien n'est codé côté serveur) : le téléphone ne reçoit jamais l'image nette avant l'heure ; 5 versions privées, chronomètre, pénalités et score au serveur ; entraînement séparé.

Labo (démo) :

- `lib/labo` + `assets/labo` : démo de « Image floue », chargée seulement si `__DEV__` (dans `play.tsx`). Ni base, ni réseau, ni XP. Elle n'est PAS protégée contre la triche : ne jamais la réutiliser pour un jeu classé.
- `supabase/dev` : commandes SQL de test pour l'utilisateur. Jamais une migration, jamais une fonction ouverte à l'app.

Moteur de défis :

- Côté serveur : calendrier `arena_challenges`, parties `arena_attempts`, réponses `arena_answers`. Ajouter un jeu = une ligne dans `arena_formats` + cinq fonctions `arena_<jeu>_draw/_shuffle/_view/_grade/_reveal`.
- Côté app : `lib/arena`. Ajouter un jeu = son fichier + une ligne dans `games.ts`.
- Les fonctions internes commencent par `arena_` et sont interdites à l'app.
- Anciennes tables du quiz (`daily_questions`, `quiz_answers`) : gardées jusqu'à ce que l'utilisateur ait testé sur son téléphone et donné son accord pour les supprimer.
- Le jour du défi vient seulement de `arena_day()` (heure de Paris, 09j). Ne jamais le recalculer ailleurs.

## Vérification

- Contrôle TypeScript : `npx tsc --noEmit`
- Tests de sécurité de la base (base temporaire, jamais la vraie) : `npm run test:db`
