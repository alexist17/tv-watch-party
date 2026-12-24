# Fichiers SQL : dans quel ordre les lancer

Tu lances chaque fichier toi-même : Supabase > SQL Editor > New query, coller, Run.

**Avant de lancer un fichier :**

1. Regarde son état dans le tableau.
2. S'il est « Lancé », ne le relance pas.
3. Les fichiers au-dessus de lui doivent tous être « Lancé ».
4. Après le lancement, tu dois voir seulement des « OK ». Sinon, arrête-toi et montre le message à Claude.

Dernière mise à jour : 24/12/2026.

## L'ordre

| Ordre | Fichier | À quoi il sert | État | Résultat attendu |
|---|---|---|---|---|
| 1 | `01_schema_fondations.sql` | Comptes, listes, sécurité | Lancé | |
| 2 | `02_corrections_fondations.sql` | Corrections du 01 | Lancé | |
| 3 | `03_catalogue_serveur.sql` | Catalogue rempli par le serveur | Lancé | |
| 4 | `04_episodes.sql` | Épisodes vus et notes | Lancé | |
| 5 | `05_commentaires.sql` | Discussions | Lancé. **Ne jamais relancer** | |
| 6 | `06_reponses.sql` | Réponses aux commentaires | Lancé | |
| 7 | `07_quiz_du_jour.sql` | Premier quiz | Lancé. **Ne jamais relancer** | |
| 8 | `08_moteur_defis.sql` | Moteur de défis | Lancé. **Ne jamais relancer** | |
| 9 | `09_quiz_dix_questions.sql` | Quiz à 10 questions | Lancé | 8 OK |
| 10 | `09b_confidentialite.sql` | Liste et stats privées | Lancé | 8 OK |
| 11 | `09d_badges.sql` | Badges | Lancé. **Ne jamais relancer** | 8 OK |
| 12 | `09e_limite_badges.sql` | Limite de l'écran Succès | Lancé. **Ne jamais relancer** | 3 OK |
| 13 | `09f_cache_catalogue.sql` | Mémoire de Découvrir | Lancé | 3 OK |
| 14 | `09c_acteurs.sql` | Fiche acteur, favoris | Lancé. **Ne jamais relancer** | 8 OK |
| 15 | `09g_limite_catalogue.sql` | Limites du catalogue, genres | Lancé | 7 OK |
| 16 | `09h_paliers.sql` | Badges à paliers | Lancé | 10 OK |
| 17 | `09i_compte.sql` | Pseudo, suppression de compte, plafond des acteurs favoris | Écrit, **à relire puis à lancer** | 9 OK |
| 18 | `09j` | Ligues simples | Pas encore écrit | |
| 19 | `09k` | Parcours | Pas encore écrit | |
| 20 | `10_frise.sql` | Jeu La Frise | Écrit. **Ne pas lancer maintenant** : ses écrans ne sont pas prêts | |

Le 09c porte la lettre « c » mais se lance bien après le 09e : les lettres ne donnent pas l'ordre, ce tableau si.

La fonction `catalog` peut être redéployée : le 09g, dont elle a besoin, est lancé.

La fonction `delete-account` se déploie **après** le 09i, avec « Verify JWT » activé.

## Ce qu'il ne faut jamais relancer

| Fichier | Ce qui se passerait |
|---|---|
| 05 | Il remet ses anciennes règles, remplacées par le 06 |
| 07 | Il rouvre l'ancien quiz : on pourrait jouer deux fois |
| 08 | Il remet l'ancien tirage du quiz, remplacé par le 09 |
| 09c, 09d, 09e | Ils s'arrêtent avec une erreur, sans rien changer |

**Si tu relances un fichier par erreur, ne lance rien d'autre et demande à Claude.**

Cas particulier : si le 09c ou le 09e affiche « Lance d'abord… », c'est normal. **Ne suis pas ce message** : tes badges marchent, il n'y a rien à réparer.

## Les fichiers qui ne changent pas la structure

- `content/` : questions de quiz, films et parcours, en brouillon. Toi seul les passes à « validée ». Ne relance pas un fichier déjà lancé.
- `dev/` : commandes de test pour toi. Elles ne sont dans aucun ordre.
- `tests/` : contrôles lancés par Claude sur une base temporaire, jamais sur la vraie.
