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
Il nomme et classe les vêtements, propose des tenues selon l'occasion et compose la valise. Sans lui, tu remplis les fiches à la main et des règles simples font les tenues et la valise.

1. Crée une clé API sur https://platform.claude.com.
2. Supabase, **Edge Functions > Secrets** : ajoute `ANTHROPIC_API_KEY` et `ALLOWED_EMAILS` (ton adresse ; plusieurs adresses séparées par des virgules). Sans `ALLOWED_EMAILS`, la fonction refuse tout le monde.
3. **Edge Functions > Deploy a new function > Via Editor** : nomme-la `claude`, colle `supabase/functions/claude/index.ts`, déploie, puis désactive « Verify JWT » dans ses réglages (la fonction vérifie la connexion elle-même).

Le modèle est `claude-opus-5-5`, modifiable dans `index.ts`. Si Claude décline une demande, l'API peut passer à un modèle de secours (`fallbacks`).

## Ce qui part où
- Le détourage se fait sur l'appareil.
- Photo détourée, fiches, tenues et voyages : ton projet Supabase, lisibles par ton compte seulement.
- Avec Claude activé : une petite image détourée, et la liste texte de ta garde-robe, partent chez Anthropic.
- Météo : la destination et les dates partent chez Open-Meteo.

## Code
`public/app.js` interface, `logic.js` tenues et valise, `photo.js` et `cut.js` détourage, `store.js` données.
Tests : `node --test tests/logic.test.mjs`

Détourage : modèles U²-Net (u2netp) et silueta, distribués par le projet rembg, exécutés par ONNX Runtime Web.
