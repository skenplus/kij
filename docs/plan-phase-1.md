# Plan Phase 1 « Noyau » : Orchestrateur, Détection, Linguistique, Rapport, Qualité

Plan préparé avec l'agent `planner` (`.claude/agents/planner.md`).

## Principe
On ajoute les 5 agents du noyau au serveur existant (`server/`), en 4 étapes.
Chaque étape fonctionne seule et peut être mise en ligne seule.

## Stack du MVP
- **Node/Express + API Claude, dans `server/`** : le serveur tourne déjà avec Claude et Render.
- Logique complémentaire : `/chat` est conservé **et** `/analyze` est ajouté. Le modèle se règle par variable d'environnement.
- Supabase vient en Phase 3 : pour l'instant, les résultats sont renvoyés en JSON.

## Étape A : Base + Linguistique ✅ faite
- `server/src/lib/claude.js` : client Claude commun, sortie JSON validée par schéma, repli en cas de refus.
- `server/src/lib/anonymize.js` : masque emails, téléphones, IBAN, n° de sécurité sociale, cartes **avant** l'appel à Claude.
- `server/src/lib/format.js` : format de réponse en 12 sections.
- `server/src/agents/linguistique.js` + `server/prompts/linguistique.md` : agent de correction.
- Route `POST /analyze` : reçoit `{ texte }` et renvoie le JSON en 12 sections.

## Étape B : Détection de fichiers
- `server/src/lib/extract.js` : envoi de fichiers (`multer`), PDF (`pdf-parse`), DOCX (`mammoth`), TXT/MD. 5 Mo max, autres formats refusés. Risque moyen.
- `server/src/agents/detection.js` : classe le contenu (CV, contrat, rapport, facture, code, tableau, image) avec un niveau de confiance. Les images sont seulement signalées (Gemini plus tard).

## Étape C : Orchestrateur, Rapport, Qualité
- `server/src/agents/rapport.js` : résumé pour décideur, analyse, plan d'action.
- `server/src/agents/qualite.js` : contradictions, cohérence, niveau de confiance, points à vérifier par un humain. Analyse non clinique.
- `server/src/agents/orchestrateur.js` : anonymisation → détection → linguistique → rapport → qualité. Une seule relance du rapport si la qualité est « faible ».

## Étape D : Interface
- `site/analyse.html` + `site/js/analyse.js` : zone de texte **et** envoi de fichier, affichage des 12 sections, rappel de ne pas envoyer de données sensibles.

## Tests
- `node:test` (inclus dans Node), lancé par `npm test` dans `server/`, sans clé API (Claude simulé).
- Tests manuels sur 5 vrais documents : CV, contrat, facture, rapport, texte plein de fautes.

## Risques et parades
- **Fuite de données perso** : anonymiser avant tout appel externe, ne jamais journaliser le texte. Limite : les noms et adresses postales ne sont pas détectés.
- **Coût et lenteur (5 appels en étape C)** : choix du modèle par variable d'environnement, une seule relance au maximum, limite de requêtes.
- **Réponse mal formée** : sortie JSON par schéma, sinon erreur 422 avec « confiance faible ».
- **Démarrage lent de Render gratuit** : afficher « analyse en cours… ».

## Critères de réussite
- [x] `/analyze` renvoie toujours les 12 sections avec un niveau de confiance.
- [x] Aucun email, téléphone, IBAN ou n° de sécurité sociale de test n'arrive jusqu'à Claude.
- [x] `/chat` marche toujours comme avant.
- [x] `npm test` passe sans clé API.
- [ ] Les 5 types de documents de test sont bien classés (étape B).
- [ ] Chaîne complète avec rapport et contrôle qualité (étape C).
- [ ] Page d'analyse en ligne (étape D).
