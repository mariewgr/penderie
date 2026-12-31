# Penderie

Ta garde-robe en photos détourées, tes tenues au calendrier et ta valise prête pour chaque voyage.

## Essayer sur ton Mac

```bash
python3 tools/serve.py
```

Ouvre http://localhost:4173 puis « Importer mes 118 vêtements ». Tant que `public/config.js` est vide, tout reste dans ce navigateur.

## Mettre en ligne

Supabase garde les comptes, les données et les photos. Il n'héberge pas les pages : c'est le rôle de Netlify (ou Cloudflare Pages, Vercel…).

### 1. Supabase : la base
1. Crée un projet sur https://supabase.com (région Europe).
2. **SQL Editor** : colle tout `supabase/migrations/20261220000000_penderie.sql`, puis **Run**.
3. **Project Settings > API Keys** : copie l'URL du projet et la clé *publishable* (ou *anon*) dans `public/config.js`. Jamais la clé *secret* ni *service_role*.

### 2. Importer tes vêtements
1. Dans **Authentication > URL Configuration**, ajoute `http://localhost:4173/` aux Redirect URLs.
2. Relance l'app sur ton Mac, crée ton compte, confirme l'e-mail et connecte-toi.
3. « Importer mes 118 vêtements ». Si tu as déjà utilisé le mode local, passe plutôt par l'icône de compte, « Envoyer les données de cet appareil ».

Le dossier `seed/` sert seulement à cet import. Ne le mets pas en ligne.

### 3. Le site
1. Dans Netlify, relie le site au dépôt GitHub : **Project configuration > Build & deploy > Link repository**. `netlify.toml` indique déjà le dossier à publier (`public`). Ensuite, chaque envoi sur `main` met le site à jour. (Sans GitHub : dépose le dossier `public` dans **Deploys**.)
2. Dans Supabase, **Authentication > URL Configuration**, mets l'adresse du site en Site URL et dans les Redirect URLs.
3. Sur iPhone : ouvre le site dans Safari, puis Partager > Sur l'écran d'accueil.
4. Une fois ton compte créé, ferme les inscriptions : **Authentication > Sign In / Providers**, désactive « Allow new users to sign up ».

### 4. Claude (facultatif, payant à l'usage)
Il propose des tenues selon l'occasion et compose la valise. Sans lui, des règles simples s'en chargent.

1. Crée une clé API sur https://platform.claude.com.
2. Supabase, **Edge Functions > Secrets** : ajoute `ANTHROPIC_API_KEY` et `ALLOWED_EMAILS` (ton adresse ; plusieurs adresses séparées par des virgules). Sans `ALLOWED_EMAILS`, la fonction refuse tout le monde.
3. **Edge Functions > Deploy a new function > Via Editor** : nomme-la `claude`, colle `supabase/functions/claude/index.ts`, déploie, puis désactive « Verify JWT » dans ses réglages (la fonction vérifie la connexion elle-même).

Le modèle est `claude-opus-5-6`, modifiable dans `index.ts`. Si Claude décline une demande, l'API peut passer à un modèle de secours (`fallbacks`).

### 5. Google : reconnaissance (gratuite) et photo de boutique (payante), facultatif
À l'ajout d'une photo, Gemini (`gemini-3.5-flash-lite`, puis d'autres modèles s'il est saturé) remplit le nom, la catégorie, la couleur, la saison et le style. Sans lui, tu remplis les fiches à la main.

Dans « Retoucher » ou sur la fiche d'un vêtement déjà enregistré, une IA de Google (`gemini-nano-banana-3`) redessine le vêtement défroissé, sans cintre ni personne. Tu compares et tu choisis ; ta photo est conservée. Environ 0,034 $ par essai, sans offre gratuite.

1. Sur https://aistudio.google.com/apikey, crée une clé. Sans facturation, la reconnaissance marche dans la limite du quota gratuit, et Google peut utiliser les images envoyées pour améliorer ses produits. La photo de boutique demande un projet dont la **facturation est activée** ; fixe-toi alors un plafond de dépenses et mets `boutique: true` dans `public/config.js` pour afficher le bouton.
2. Supabase, **Edge Functions > Secrets** : ajoute `GEMINI_API_KEY`. `ALLOWED_EMAILS` (étape 4) doit aussi contenir ton adresse.
3. **Edge Functions > Deploy a new function > Via Editor** : nomme-la `boutique`, colle `supabase/functions/boutique/index.ts`, déploie, puis désactive « Verify JWT » dans ses réglages.

## Ajouter un vêtement
La photo est détourée, éclaircie, débarrassée de sa dominante de couleur, redressée et cadrée sur le vêtement. Tout se corrige dans « Retoucher ». Si le fond est difficile, l'app passe seule au détourage précis (44 Mo la première fois). Si rien n'y fait, elle garde la photo entière. Un mur ou un drap clair donne les couleurs les plus justes.

## Linge, météo et sauvegarde
- **Linge** : une pièce au linge ne sort plus dans les tenues proposées. La valise peut la contenir, avec la mention « au linge ».
- **Météo** : indique ta ville dans « Proposer une tenue » ; elle est retenue sur cet appareil. Pendant un voyage, c'est la destination qui compte.
- **Sauvegarde** : icône de compte, « Préparer une sauvegarde ». Le fichier contient aussi les photos. « Restaurer » ajoute ce qui manque, sans rien remplacer.

## Hors ligne
Après une première ouverture avec connexion, l'app s'ouvre et se modifie sans réseau. Les modifications attendent sur l'appareil (« 3 à envoyer » en haut) et partent au retour de la connexion, tant que l'app est ouverte. Si la même fiche a été modifiée sur deux appareils, le dernier envoi l'emporte. Claude, Google et la météo ont besoin du réseau. Le détourage marche hors ligne s'il a déjà servi une fois sur l'appareil.

Se déconnecter efface la copie gardée sur l'appareil. Sur localhost, le service worker est désactivé.

## Ce qui part où
- Le détourage se fait sur l'appareil.
- Photo détourée, fiches, tenues et voyages : ton projet Supabase, lisibles par ton compte seulement.
- Avec Google activé : à chaque ajout, une petite image du vêtement détouré (la photo entière si le détourage a échoué) part chez Google.
- Avec Claude activé : la liste texte de ta garde-robe part chez Anthropic.
- Photo de boutique, seulement quand tu appuies sur le bouton : la photo entière, fond compris, le nom et la catégorie partent chez Google.
- Météo : la destination ou ta ville, et les dates, partent chez Open-Meteo.

## Code
`public/app.js` interface, `logic.js` tenues et valise, `photo.js` et `cut.js` détourage, `store.js` données et file d'envoi, `sw.js` ouverture hors ligne (un nouveau fichier de l'app s'ajoute à sa liste `SHELL`), `supabase.js` bibliothèque supabase-js 2.45.4.
Tests : `node --test tests/logic.test.mjs`

Détourage : modèles U²-Net (u2netp) et silueta, distribués par le projet rembg, exécutés par ONNX Runtime Web.
