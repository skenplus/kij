# Fiche de mission — Fabrique autonome d'agents

**Mode : Mission autonome approuvée.** La demande « Créer des agents et sous-agents sans intervention humaine » (2026-12-20) vaut accord pour ce qui suit, et seulement pour cela. Tout le reste attend l'accord de l'utilisateur.

## Ce que la fabrique fait seule

Pour chaque mission reçue (`npm run fabrique -- mission "<texte>"`) :

1. **Anonymiser** la demande : e-mails, téléphones, IBAN, numéros de sécurité sociale et de carte, secrets (`server/fabrique/regles.js`). Rien d'autre ne part vers l'API.
2. **Découper** la mission en tâches (AG-2026-001.1 analyste-mission).
3. **Réutiliser avant de créer**, puis **composer** l'équipe (AG-2026-001 fabrique-agents), dans les plafonds :
   - 3 agents par mission ;
   - 2 sous-agents par agent ;
   - 3 modèles par mission ;
   - deux niveaux au plus.
4. **Rédiger** les fiches et les prompts système (AG-2026-001.2 redacteur-fiches).
5. **Contrôler** chaque fiche :
   - par les règles déterministes (`validerPlan`, `validerFiche`) ;
   - par la revue de sécurité AG-2026-002.1, qui tourne sur un autre modèle que le rédacteur.
6. **Tester** chaque agent et sous-agent sur son cas de test. Le verdict vient de AG-2026-002 qa-agents, sur un autre modèle que l'agent testé, et le code le recontrôle critère par critère.
7. **Inscrire** le résultat au Registre :
   - `agents.json` ;
   - `registre.csv`, les fiches et les exports, générés à partir de `agents.json` ;
   - `journal.jsonl` ;
   - le rapport de mission dans `missions/`.

## Ce que les agents créés peuvent faire

- Lire les entrées qu'on leur fournit (`entrees_fournies`).
- Déléguer à leurs propres sous-agents déclarés (`deleguer_sous_agents`), pour les seuls agents principaux. Un sous-agent n'a aucun outil.

Un agent qui aurait besoin d'un autre accès est créé au statut **Proposé (N1)** et n'est ni testé ni exécuté avant l'accord de l'utilisateur. Ces accès sont :

- `recherche_web`
- `depot_code`
- `fichiers_utilisateur`
- `messagerie`
- `donnees_personnelles`
- `declenchement_automatique`
- `production`

## Arrêts automatiques (jamais levés par la fabrique)

| Situation | Effet |
|---|---|
| `FABRIQUE_ACTIVE=0` | Aucun appel ; relu avant chaque appel, y compris en cours de mission. |
| Plafond d'appels (`FABRIQUE_MAX_APPELS`, 60) ou de coût estimé (`FABRIQUE_PLAFOND_USD`, 3 $) atteint | Arrêt propre ; ce qui est déjà construit est inscrit avec son vrai statut. |
| Données de santé, financières, de clients ou personnelles de tiers | Arrêt après l'analyse ; accord explicite, anonymisation ou IA locale requis. |
| Mission contraire à la loi ou aux règles KIJ (diagnostic clinique, conseil d'investissement personnalisé, fraude…) | Arrêt après l'analyse. |
| Plan hors plafonds deux fois de suite | Arrêt ; rien n'est inscrit. |
| Fiche refusée par les règles ou par la revue de sécurité deux fois de suite | La famille d'agents est rejetée ; le reste de la mission continue. |
| Deux échecs au test | L'agent passe **Suspendu** ; revenir au choix de l'IA (étape 4). |
| Refus du modèle (`stop_reason: refusal`) | Repli côté serveur (`fallbacks: "default"`) pour Opus et Sonnet. Si le refus persiste, l'étape échoue proprement. |

## Statuts et preuves

| Statut | Preuve | Atteint par |
|---|---|---|
| Proposé | N1 | Fiche validée, accès en attente d'accord |
| Configuré | N2 | Fiche validée et relue, non testée |
| Testé | N3 | Test automatisé réussi, jugé par un autre modèle |
| En service | N4 au moins | **Jamais par la fabrique** : un humain constate un test sur un cas réel et le note dans `agents.json` |
| Suspendu | — | Deux échecs, ou arrêt manuel |
| Archivé | — | Sans usage depuis 60 jours (à proposer) |

## Ce qui reste à la main de l'utilisateur

- Fournir la clé (`ANTHROPIC_API_KEY` dans `server/.env`, ou `ant auth login`). Aucune clé n'est créée par la fabrique.
- Accorder ou refuser les accès des agents « Proposé ».
- Passer un agent « En service » après un test réel (N4).
- Installer une configuration Claude Code : copier un fichier de `exports/claude-code/` vers `.claude/agents/`, avec `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=2`.
- Programmer un déclenchement automatique (n8n, cron) de la fabrique.
