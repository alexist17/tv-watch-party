# E-mails : ce que tu devras changer toi-même

Rien n'est fait pour l'instant. Tant que ces réglages manquent, « Mot de passe oublié » ne marche pas pour tes proches : l'envoi intégré de Supabase n'écrit qu'aux membres de ton projet, 2 e-mails par heure.

## 1. Chez Mailjet

1. Crée le compte et ajoute ton domaine.
2. Ajoute chez ton vendeur de domaine les lignes SPF et DKIM que Mailjet te donne. Attends que Mailjet affiche le domaine comme validé.
3. Désactive le suivi des clics et des ouvertures.
4. Note la clé API et la clé secrète. **Ne les mets jamais dans le chat, dans l'app, ni dans Git.** Elles vont seulement dans Supabase.

## 2. Dans Supabase : l'envoi (SMTP)

Authentication > Emails > SMTP Settings, puis active « Custom SMTP » :

| Champ | Valeur |
|---|---|
| Sender email | une adresse de ton domaine |
| Sender name | le nom de l'app |
| Host | `in-v3.mailjet.com` |
| Port | `587` |
| Username | la clé API de Mailjet |
| Password | la clé secrète de Mailjet |

## 3. Dans Supabase : le modèle avec le code

Authentication > Emails > Templates > « Reset password ».

Objet : `Ton code pour changer de mot de passe`

```html
<p>Voici ton code : <strong>{{ .Token }}</strong></p>
<p>Il est valable 10 minutes. Écris-le dans l'app.</p>
<p>Tu n'as rien demandé ? Ignore ce message et ne donne ce code à personne.</p>
```

Il ne doit rester **aucun** `{{ .ConfirmationURL }}` dans ce modèle.

## 4. Dans Supabase : la durée et la sécurité

Authentication > Sign In / Providers > Email :

| Réglage | Valeur |
|---|---|
| Email OTP expiration | `600` secondes (10 minutes). Par défaut : 3600 |
| Email OTP length | `6` |
| Minimum password length | `8` |

**Attention :** les 10 minutes s'appliquent aussi au lien de confirmation d'une inscription.

Authentication > Rate Limits : le nombre d'e-mails par heure passe à 30 avec ton SMTP. Garde 30 pour la bêta, et ne monte pas les autres limites.

Facultatif, dans les modèles d'e-mails : active la notification « Password changed ». Elle prévient la personne si quelqu'un d'autre change son mot de passe.

## 5. Le test

1. Avec ton compte : demande un code, vérifie qu'il arrive et qu'il marche.
2. Avec une adresse sans compte : l'app doit afficher exactement le même message, et rien ne doit arriver.
3. Attends 11 minutes avec un code : il doit être refusé.

Les noms des menus peuvent changer un peu. Si tu ne trouves pas un réglage, ne devine pas : envoie une capture d'écran à Claude, sans les clés.
