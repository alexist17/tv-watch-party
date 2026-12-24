# Cahier des charges : Ligues (module « arena »)

> Texte de l'utilisateur, reçu le 24/12/2026, copié sans modification.

Contexte : tu connais déjà TV Watch Party (nom provisoire, voir CLAUDE.md et les migrations 01 à 07, y compris le quiz du jour). Je veux ajouter à l'onglet « Jouer » une partie compétitive, inspirée du principe de PlayUS : un défi par jour entre amis, dans des ligues, avec des saisons limitées. On reprend l'idée, mais avec nos propres jeux, notre nom et notre style. Rien de PlayUS n'est copié (ni noms, ni visuels, ni textes).

IMPORTANT : ne code rien tout de suite. Lis tout, puis réponds avec un plan (section 16).

## 1. NOMS
- Le produit s'appelle TV Watch Party. Dans le code, ce module s'appelle « arena » (nom interne).
- Dans l'app, la partie compétitive s'appelle « Ligues », dans l'onglet « Jouer », à côté de « Défi du jour » (le défi commun à tous).
- Enregistre ce cahier des charges dans docs/ARENA_SPEC.md et ajoute un pointeur dans CLAUDE.md.

## 2. VISION
Un mode compétitif et social : on crée une ligue, on choisit des thèmes (Marvel, Harry Potter, etc.), on s'affronte dans un défi par jour pendant une saison, et le meilleur gagne une couronne. Il doit être très intuitif, premium, compétitif, accessible aux débutants comme aux passionnés, renouvelé chaque jour, et rester amusant après plusieurs mois.

## 3. LIGUES
Chaque utilisateur peut créer une ligue. Paramètres :
- nom de la ligue ;
- avatar choisi parmi des avatars prédéfinis (pas d'envoi de fichier, pour ne pas avoir à modérer des images) ;
- 1 à 5 thèmes (section 4) ;
- nombre de participants, 20 au maximum ;
- privée ou publique ;
- invitation par lien ou par code ;
- durée de la saison (14 jours par défaut) ;
- niveau de difficulté ;
- nombre maximum de tentatives classées par jour : 1, 2 ou 3 (section 6).
Le créateur est l'administrateur : il invite, règle les paramètres et consulte les statistiques.

## 4. THÈMES
- Le catalogue de 161 thèmes est dans le fichier catalogue-themes.csv, à la racine du dossier du projet (colonnes : Thème, Famille, Type, Idées de défis, Priorité, Statut). Ne charge AUCUN thème pour l'instant. Au lancement, seuls les 10 thèmes « Lancement » seront chargés, par un fichier SQL à part que je relirai avant de le lancer.
- Une ligue choisit 1 à 5 thèmes (table de liaison ligue-thèmes). Chaque jour de la saison, le défi porte sur UN seul thème de la ligue, en alternant, jamais le même deux jours de suite quand il y en a plusieurs. Un jour « Mélange » pourra venir plus tard.
- Un thème n'est proposable à la création d'une ligue que s'il a assez de contenu validé.
- Les thèmes créés par un joueur (privés) ne servent que dans ses propres ligues privées.
- Ajoute les années 2020 aux thèmes par époque (1980, 1990, 2000, 2010, 2020).

## 5. SAISONS
- Durée : 14 jours, soit 14 défis quotidiens.
- À la fin : le classement est clôturé définitivement, le vainqueur reçoit une couronne, les trois premiers reçoivent des récompenses, les statistiques sont archivées, une nouvelle saison peut démarrer automatiquement.
- Historique des saisons remportées sur chaque profil.
- Les récompenses de saison (couronne, gemmes) ne sont données qu'avec au moins 3 vrais membres dans la ligue, avec un plafond hebdomadaire de gemmes. Cela évite de gagner en créant une ligue avec ses propres faux comptes.

## 6. DÉROULÉ D'UN DÉFI, ENTRAÎNEMENT ET TENTATIVES
Le défi est le même pour tous les membres d'une même ligue, réalisable en 1 à 3 minutes, et se termine à la fin du jour (heure UTC pour l'instant).
Parcours du joueur :
1. Dans la ligue, il appuie sur la case « Défi » : une roulette tourne avec les défis possibles, puis s'arrête sur le défi du jour. La roulette est UNIQUEMENT une animation : le défi est choisi par le serveur, le même pour tous, le joueur ne peut ni relancer ni influencer. Prévois de pouvoir passer l'animation (accessibilité).
2. Sur le défi, deux boutons : « Jouer » et « Essayer d'abord ».
3. « Essayer d'abord » : un entraînement non comptabilisé pour comprendre la mécanique, qui donne ni points, ni XP, ni score classé. Il utilise un contenu SÉPARÉ du défi officiel du jour (jamais les mêmes questions), pour ne pas révéler les réponses du jour.
4. « Jouer » : tentative officielle classée, chronomètre mesuré par le serveur, notation, écran de résultat, explication des réponses.
Tentatives classées :
- Le créateur de la ligue fixe un maximum de 1, 2 ou 3 tentatives classées par jour. On garde le meilleur score.
- Chaque tentative tire d'AUTRES questions du même niveau (sinon un joueur apprendrait les réponses à la première).
- Tout le monde a accès au même maximum. Les deux premières tentatives sont gratuites. La troisième, si la ligue l'autorise, se débloque en regardant une vidéo récompensée (publicité d'environ une minute, toujours un choix du joueur, jamais pendant un défi, clairement identifiée comme publicité) ; les abonnés Plus et Premium la débloquent sans vidéo. Personne ne dépasse le maximum de la ligue, et aucune tentative ne s'achète : un abonné ne gagne aucun avantage de classement, seulement le confort de sauter la vidéo.
- Au-delà du maximum, le joueur peut continuer à jouer en mode « bonus » : jamais classé, aucun point de ligue ni couronne. Gratuit : quelques parties d'entraînement par jour, ou davantage en regardant une vidéo. Plus et Premium : plus de parties d'entraînement et de défis hors classement.
- Ne branche PAS pour l'instant les publicités ni les abonnements : prévois seulement dans la base et dans l'app la séparation « tentatives classées / entraînement / bonus » et le point où la vidéo débloquera la tentative.

## 7. MINI-JEUX
Bibliothèque évolutive : on doit pouvoir ajouter un jeu sans refaire le reste. Chaque jeu a sa mécanique, son interface, un score, une difficulté progressive, une animation de résultat et un mode entraînement.
Liste cible :
A. Culture : classement chronologique (La Frise), « À qui appartient cet objet ? », « Qui suis-je ? » (indices progressifs), silhouette ou zoom, poster mystère, quiz express, chronologie d'événements, associations (acteurs, personnages, films), titre mélangé, l'intrus.
B. Mémoire : memory cinéma, trouve les différences, image pixelisée, mémorise la scène.
C. Arcade : Movie Rush, puzzle cinéma, attrape le bon personnage, réflexe cinéma, labyrinthe des univers, tri express.
Aussi : « Lequel est sorti en premier ? » (deux films, on enchaîne pendant 60 s, il réutilise les films validés de La Frise).
Ordre de lancement : d'abord les jeux sans image et vérifiables par le serveur (quiz express, La Frise, « Lequel d'abord ? »). Les jeux qui utilisent des affiches, silhouettes ou images protégées attendent une vérification des licences. Pour les jeux d'arcade mesurés par le téléphone :
- ils ne sont proposés qu'en ligue privée ;
- le serveur ne reçoit jamais un score, il reçoit les temps, calcule le score lui-même, refuse les temps impossibles (moins de 100 ms) et vérifie que le total tient dans le temps réel écoulé depuis le départ ;
- aucun classement mondial sur ces jeux ;
- les ligues publiques n'utilisent que des jeux vérifiables par le serveur.
Le score de chaque jeu est sur 1000, toujours calculé par le serveur.

## 8. QUESTIONS ET CONTENU
- Chaque question est liée à un thème, un film ou une série, une catégorie, un niveau de difficulté, une bonne réponse, des mauvaises réponses, une explication et un lien de source réellement consulté.
- Tu rédiges des brouillons. Tu ne passes JAMAIS une question à « validée » : seul moi le fais, après avoir ouvert la source. Ne jamais inventer un fait sans source. Ne jamais copier un texte protégé : écris avec tes mots.
- Pas d'affiches, de silhouettes, d'extraits ni de musiques protégés sans licence.
- Les dates de La Frise viennent de notre propre table validée, pas de TMDB en direct, tant que la licence commerciale n'est pas réglée.
- Prévoir des outils d'administration pour ajouter, modifier, valider, retirer des questions.

## 9. CLASSEMENT
Points par place dans la ligue chaque jour : 1re 100, 2e 85, 3e 70, 4e 55, 5e 40, 6e 30, 7e 20, 8e 10. Pour toutes les places au-delà de la 8e, un minimum de points de participation (par exemple 5). Égalité : score brut, puis temps. Classement mis à jour après chaque défi, par ligue, avec des statistiques individuelles. Dans le détail de la ligue : le score des autres membres est visible, et un graphique montre la position de chaque joueur jour après jour pendant la saison. On ne peut jamais acheter de points de classement. Les scores affichés ne contiennent jamais les réponses.

## 10. FIL D'ACTIVITÉ ET CHAT DE LIGUE
Chaque ligue a un fil chronologique unique qui mélange :
- les événements générés par le serveur : « X a commencé son défi », « X a terminé avec 840 points », « X t'a dépassé », « nouveau défi disponible » ;
- les messages du chat (phase 4).
Chaque joueur peut masquer son statut « en train de jouer ». Les événements du fil sont créés par le serveur, pas par l'app. Le chat (phase 4) vient avec modération : signalement, blocage, limite de messages, protection contre les spoilers. Propose dans ton plan à quelle phase placer le fil sans chat.

## 11. GEMMES (phase 3, ne pas commencer maintenant)
Monnaie virtuelle, JAMAIS achetable avec de l'argent réel, sans aucun avantage au classement. Récompenses : défi terminé 5, série de 3 jours 15, série de 7 jours 40, victoire quotidienne +10, saison 1re 150, 2e 100, 3e 75, avec un plafond hebdomadaire. Boutique cosmétique (cadres, avatars, bannières, thèmes visuels, badges, titres, indices dans l'entraînement). Registre des transactions côté serveur. Pas de multiplicateur de série, pas de mécanique qui pousse à ne jamais manquer un jour.

## 12. NOTIFICATIONS
Nouveau défi disponible, un ami a terminé, série en cours, fin de saison proche, récompense disponible, nouvelle saison. Notifications de rivalité (« X a dépassé ton score », « reviens avant la fin du défi ») : désactivées par défaut, activables par le joueur, avec un plafond de 3 notifications par jour au total, toutes ligues confondues. Tout est réglable par l'utilisateur.

## 13. INTERFACE
Sombre, élégante, premium et cinématographique, animations fluides, effets lumineux discrets, typographie moderne, sans surcharger. Le défi du jour est accessible immédiatement. Écrans : accueil Ligues, création de ligue, rejoindre une ligue, détail d'une ligue (classement, graphique, fil), roulette et défi du jour, entraînement, résultat, profil du joueur, historique des saisons, boutique (plus tard), chat (plus tard), administration de ligue. L'interface doit rester utilisable en thème clair.

## 14. SÉCURITÉ ET ANTI-TRICHE
Mêmes règles que le quiz du jour :
- Tables fermées à l'app (RLS activée, aucune règle, aucun droit). L'app passe par des fonctions à search_path fixe, EXECUTE réservé à « authenticated », jamais « anon ».
- Bonnes réponses jamais envoyées avant la réponse du joueur. Ordre des choix mélangé côté serveur pour chaque joueur.
- Chronomètre et tentatives mesurés par le serveur. Réponse définitive. Pas de double soumission. Appels limités, y compris les refusés. Journalisation des résultats.
- Codes d'invitation longs, aléatoires, avec durée de vie et nombre d'essais limité. Une ligue privée n'est visible que de ses membres. Le blocage entre joueurs est respecté. Signalement des noms de ligue et de joueur.
- Un seul compteur d'XP (30 maximum par jour, tous formats confondus), un seul check-in par jour.
- Le jour du défi suit pour l'instant l'heure UTC. Note-le dans CLAUDE.md : à rendre dépendant du fuseau du joueur avant d'ouvrir aux États-Unis.
- Les migrations 01 à 07 ne sont jamais modifiées : tout changement va dans un nouveau fichier numéroté.
- Le quiz actuel de 5 questions reste jouable jusqu'à ce que j'aie validé au moins 10 questions.
- Architecture modulaire : ligues, saisons, défis, mini-jeux, questions, classements, gemmes, récompenses, notifications, social. Réutilise l'authentification, les profils, la navigation et le design existants. Ne casse rien.

## 15. PHASES
Phase 1 : moteur de défis (calendrier côté serveur, jamais le même format deux jours de suite), quiz, La Frise, puis ligues, saisons et classements. Phase 2 : contenu, nouveaux jeux, administration, fil d'activité. Phase 3 : gemmes et boutique. Phase 4 : chat, rivalités, notifications, défis amicaux. Phase 5 : optimisation, anti-triche avancée, accessibilité, internationalisation. Les publicités et les abonnements sont branchés plus tard, après cette base.

## 16. CE QUE JE VEUX EN RÉPONSE
Ne code rien. Écris-moi :
1. Un plan de la phase 1, étape par étape, avec pour chacune : le fichier SQL que je relirai avant de le lancer, la liste des tests de sécurité, et ce que je dois faire à la main.
2. La liste de ce que tu laisses de côté pour l'instant.
3. Les points où tu as un doute ou où tu n'es pas d'accord avec moi.
Je veux un module réellement fonctionnel, connecté à la base, pas une maquette : chaque bouton fonctionne, chaque défi est jouable, les résultats et classements sont enregistrés et calculés correctement.
