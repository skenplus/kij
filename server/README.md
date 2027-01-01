# KIJ Chat Server

Backend Express du widget de chat IA affiché sur le site KIJ (`/site`). Il expose un
unique endpoint qui relaie les messages de l'utilisateur vers l'API Claude (Anthropic)
et renvoie la réponse.

## Pourquoi un backend séparé ?

Le site (`/site`) est statique et hébergé sur GitHub Pages, qui ne peut pas exécuter de
code serveur ni cacher une clé API. Ce dossier `server/` est un petit service Node à
héberger séparément (ex. Render) ; il est le seul endroit où la clé `ANTHROPIC_API_KEY`
existe.

## Installation locale

```bash
cd server
npm install
cp .env.example .env   # puis renseigner ANTHROPIC_API_KEY et ALLOWED_ORIGINS
npm run dev
```

Le serveur écoute par défaut sur `http://localhost:3000`.

- `GET /health` → `{ "status": "ok" }`
- `POST /chat` avec `{ "messages": [{ "role": "user", "content": "..." }] }`
  → `{ "reply": "..." }`. Prompt système : `prompts/plateforme_aide_humanitaire_professionnelle.md`
  (mis en cache), modèle `claude-haiku-5-5` par défaut (`KIJ_MODEL_CHAT`), effort `low`.
- `POST /analyze` : JSON `{ "texte": "...", "mode": "complet|correction" }` (10 000 caractères max),
  **ou** formulaire `multipart/form-data` avec un champ `fichier` (et `mode` en option)
  → `{ "confiance": "élevé|moyen|faible", "sections": [{ "id", "titre", "contenu" }] }`
  (les 12 sections du format standard).
  - Fichiers acceptés : PDF, DOCX, TXT, MD, CSV, code source ; 5 Mo au plus, 20 000 caractères
    analysés au plus. Les images sont seulement signalées (aucune IA appelée).
  - Mode `complet` (par défaut) : détection du contenu (AG-2026-003.1, Haiku 5.5) et
    correction (AG-2026-003.2, Opus 5.5) en parallèle, puis rapport (AG-2026-004, Opus 5.5)
    et contrôle qualité (AG-2026-002.2, Sonnet 5.5, toujours un autre modèle que le rapport).
    Une seule relance du rapport si la qualité est « faible ». La confiance finale est celle
    du contrôle qualité.
  - Mode `correction` : l'agent Linguistique seul.
  - Les prompts des agents viennent du registre `agents/agents.json` (source unique tenue par
    la fabrique) ; un agent dont le statut n'est pas Configuré, Testé ou En service ne tourne
    pas (réponse 503). Les schémas JSON restent dans `src/agents/`.
  - Garde-fous de coût : 5 requêtes / minute / IP et `KIJ_ANALYSES_PAR_JOUR` analyses par jour
    pour tout le serveur (50 par défaut, 0 pour couper l'analyse).

### Protection des données (RGPD)

Avant l'appel à Claude, `/analyze` remplace emails, téléphones, IBAN, n° de sécurité
sociale et numéros de carte par des jetons (`[EMAIL_1]`…). Les vraies valeurs sont
remises dans la réponse, côté serveur. Le texte n'est jamais écrit dans les logs.
Ce masquage repose sur des motifs : il ne détecte pas les noms ni les adresses postales.

### Résultats conservés et journal (palier 3)

Par défaut, rien n'est conservé. Si la personne coche « Conserver ce résultat »
(`"conserver": true` en JSON, `conserver=true` ou `on` dans un formulaire) :

- le serveur chiffre le résultat (AES-256-GCM) avec une clé tirée d'un **code de 24 caractères**
  remis à la personne ; le stockage ne reçoit que l'empreinte SHA-256 de ce code et le contenu
  chiffré, jamais le code ni le texte en clair ;
- la réponse ajoute `conservation: { code, expire_le, jours }` ;
- `GET /analyses/:code` relit le résultat, `DELETE /analyses/:code` l'efface (204) ; 404 si le code
  est inconnu, supprimé ou expiré ; 20 requêtes / minute / IP ;
- durée : `KIJ_CONSERVATION_JOURS` (30 par défaut, 90 au plus) ; les résultats expirés sont purgés
  à chaque nouvelle conservation ;
- accord daté et versionné (`consentement_le`, `mention_version`).

Chaque analyse ajoute une ligne au **journal** : mode, genre de fichier, type détecté, confiance,
durée, statut HTTP. Ni texte, ni nom de fichier, ni adresse IP.

Stockage : **Supabase** si `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont définies (schéma dans
`supabase/migrations/`), **mémoire** sinon (perdu à chaque redémarrage). Le journal de démarrage
indique lequel est utilisé.

### Tests

```bash
npm test   # sans clé API : Claude est simulé (serveur + fabrique)
npm run essai:documents -- https://kij-chat-server.onrender.com   # essai réel, appels facturés
```

Une seule anonymisation pour tout le serveur : `src/lib/anonymize.js` (la fabrique l'utilise aussi).

## Variables d'environnement

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Clé API Claude (console.anthropic.com). **Jamais commitée.** |
| `ALLOWED_ORIGINS` | Domaines autorisés à appeler l'API, séparés par des virgules (CORS). |
| `PORT` | Port d'écoute (Render le fournit automatiquement). |
| `KIJ_MODEL_CHAT` | Optionnel. Modèle de `/chat` (défaut `claude-haiku-5-5`). |
| `KIJ_MODEL_ANALYSE` | Optionnel. Modèle de la correction et du rapport de `/analyze` (défaut : celui du registre, `claude-opus-5-5`). |
| `KIJ_MODEL_DETECTION` | Optionnel. Modèle de la détection du contenu (défaut : `claude-haiku-5-5`). |
| `KIJ_ANALYSES_PAR_JOUR` | Optionnel. Analyses par jour pour tout le serveur (défaut 50, 0 pour couper). |
| `KIJ_CONSERVATION_JOURS` | Optionnel. Durée de conservation d'un résultat, avec accord (défaut 30, de 1 à 90). |
| `SUPABASE_URL` | Optionnel. Adresse du projet Supabase (`https://<projet>.supabase.co`). Sans elle : stockage en mémoire. |
| `SUPABASE_SERVICE_ROLE_KEY` | Optionnel. Clé `service_role` du projet Supabase, côté serveur seulement. **Jamais commitée, jamais dans le site.** |

## Déploiement sur Render

1. Pousser ce dépôt sur GitHub (déjà fait).
2. Sur [render.com](https://render.com) → **New** → **Web Service** → connecter le repo `skenplus/kij`.
3. Configuration :
   - **Root Directory** : `server`
   - **Runtime** : Node
   - **Build Command** : `npm install`
   - **Start Command** : `npm start`
   - **Instance Type** : Free (suffisant pour démarrer)
4. Dans l'onglet **Environment**, ajouter les variables :
   - `ANTHROPIC_API_KEY` = votre clé Claude
   - `ALLOWED_ORIGINS` = `https://skenplus.github.io` (+ `http://localhost:5500` en dev)
5. Déployer. Render fournit une URL du type `https://kij-chat-server.onrender.com`.
6. Reporter cette URL dans `site/js/chat-widget.js` (constante `API_BASE_URL`) et
   republier le site (branche `gh-pages`).

### Limite du plan gratuit Render

Un service gratuit s'endort après ~15 min d'inactivité ; le premier message après une
période d'inactivité peut prendre 30-50s (cold start). C'est acceptable pour une démo,
à upgrader vers un plan payant si le trafic devient régulier.

## Fabrique autonome d'agents (`fabrique/`)

À partir d'une mission, la fabrique crée des agents et des sous-agents **sans intervention humaine** et les inscrit au Registre (`/agents`). Pour cela, elle :

1. découpe la mission ;
2. réutilise un agent existant avant d'en créer un ;
3. compose une équipe (3 agents au plus, 2 sous-agents au plus par agent) ;
4. rédige les fiches et les prompts ;
5. les fait valider par des règles fixes et par une revue de sécurité ;
6. teste chaque agent sur son cas de test, avec un juge qui tourne sur un autre modèle.

Elle est faite de ses propres agents, inscrits au Registre :

- AG-2026-001 fabrique-agents, avec ses sous-agents .1 analyste-mission et .2 redacteur-fiches ;
- AG-2026-002 qa-agents, avec son sous-agent .1 revue-securite-prompts.

Leurs prompts se lisent et se modifient dans `agents/agents.json`. Le périmètre autorisé est décrit dans `agents/MISSION.md`.

```bash
cd server
npm install
npm test                                              # 31 tests, client simulé, aucun appel réel
npm run fabrique -- mission "Corriger l'orthographe des pages du site et produire un rapport"
npm run fabrique -- mission --fichier ../agents/missions/exemple-noyau-phase1.md
npm run fabrique -- etat                              # liste du Registre
npm run fabrique -- executer AG-2026-003 "<entrée>"  # exécute un agent (délégation comprise)
npm run fabrique -- verifier                          # contrôle agents.json, régénère CSV, fiches, exports
```

| Variable | Défaut | Rôle |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Clé Claude (ou `ant auth login`). |
| `FABRIQUE_ACTIVE` | `1` | `0` arrête tout, relu avant chaque appel. |
| `FABRIQUE_MAX_APPELS` | `60` | Appels à l'API au plus par mission ou exécution. |
| `FABRIQUE_PLAFOND_USD` | `3` | Coût estimé au plus, en dollars (tarifs à revérifier). |
| `FABRIQUE_MAX_TOKENS` | `32000` | Jetons de sortie au plus par appel (en streaming). |
| `FABRIQUE_REGISTRE` | `../agents` | Dossier du Registre. |

Choix techniques :

- **API utilisée** : Messages API, via `client.beta.messages.stream`. Chaque appel passe par un `Budget` qui applique l'interrupteur et les plafonds.
- **Réflexion et effort** : réflexion adaptative, et `output_config.effort` réglé agent par agent.
- **Format des réponses** : sorties structurées (`output_config.format`, schéma JSON) pour l'analyse, le plan, les fiches, la revue et les verdicts.
- **Refus du modèle** : repli côté serveur (`fallbacks: "default"`, bêta `server-side-fallback-2026-07-01`) pour Opus 5.5 et Sonnet 5.5. Pas de repli pour Haiku 5.5, qui n'en a pas.
- **Délégation** : un agent délègue à ses sous-agents par l'outil `deleguer`, dans une boucle d'outils manuelle (8 tours au plus). L'entrée est validée par le code, et un sous-agent ne reçoit aucun outil.
- **Données personnelles** : toute entrée est anonymisée avant l'appel.

Autre voie possible : les Claude Managed Agents, où Anthropic héberge la boucle et l'environnement d'exécution. C'est en bêta, la durée des sessions est facturée en plus des jetons, et il faut créer des ressources sur le compte Anthropic, ce qui exige votre accord.

## Sécurité

- La clé API ne quitte jamais le serveur : le navigateur ne parle qu'à ce backend.
- CORS restreint aux origines listées dans `ALLOWED_ORIGINS`.
- Rate limiting : 20 requêtes / minute / IP sur `/chat` et sur `/analyze`.
- Validation stricte des messages entrants (type, longueur, nombre).
- Les erreurs détaillées sont loguées côté serveur uniquement ; le client ne reçoit
  qu'un message générique.
