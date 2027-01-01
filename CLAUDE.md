# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is an **AI multi-agent platform** that receives user requests or file uploads, routes them through specialized agents, and produces structured deliverables (reports, analyses, documents, code). The platform is designed to handle document classification, linguistic correction, research, and report generation using a complementary stack of AI tools.

Core principle: when two options are complementary, use both. Prefer "and" logic over "or" logic.

## Planned Tech Stack

| Layer | Tool | Role |
|---|---|---|
| Primary AI | Claude API | Reasoning, prompt engineering, agents, report generation, linguistic correction |
| Document analysis | NotebookLM | Organizing and synthesizing document sources |
| Multimodal / large files | Gemini API | Images, audio, video, long documents |
| Web research | Perplexity API | Market intelligence, trends, sourced facts |
| Workflow automation | n8n | Trigger-based orchestration, API calls, notifications |
| Database / memory | Supabase | PostgreSQL, auth, file storage, vector embeddings (RAG) |
| Agent teams | CrewAI | Defining and executing specialized agent crews |
| Advanced orchestration | LangGraph | State machines, conditional routing, quality loops |
| Frontend | React / Next.js | User interface |
| Backend | Python/FastAPI or Node.js | API routes, business logic |

## Architecture

```
User (chat / form / file upload)
↓
n8n  ←  receives and routes
↓
Gemini  ←  extracts content from heavy/multimodal files if needed
↓
Claude  ←  corrects request, detects objective, selects agents
↓
Perplexity  ←  verifies current information if needed
↓
CrewAI  ←  executes specialized agent team
↓
LangGraph  ←  handles conditions, quality loops, state
↓
Supabase  ←  stores file, analysis, agents used, report
↓
n8n  ←  delivers report via email / Notion / Drive / dashboard
```

## Supabase Data Schema

| Table | Purpose |
|---|---|
| `users` | Accounts, roles, permissions |
| `projects` | Project objectives, status, history |
| `files` | Uploaded files, detected type, storage URL |
| `agents` | Available agents, roles, prompts, active status |
| `skills` | Existing, missing, and generated competencies |
| `analyses` | Analysis results, agents used, confidence score |
| `reports` | Final reports, summaries, recommendations, deliverables |
| `sources` | Official sources, references, verifications |
| `patents` | Known patents, keywords, proximity risks |
| `logs` | Execution journal, errors, test events |
| `workflows` | n8n workflow definitions |

## Agent Architecture

The platform uses 20 principal agents and 36 sub-agents. The orchestrator selects and sequences the others per request.

**Core agents (Phase 1 priority):**
- **Orchestrateur** — selects agents, merges results, produces final response
- **Détection de fichiers** — classifies uploaded content (CV, contract, report, invoice, code, image, table)
- **Linguistique** — orthography, grammar, style, clarity correction
- **Rapport automatique** — structures analysis into executive summary + action plan
- **Qualité** — detects contradictions, verifies coherence, assigns confidence level

**Business agents (Phase 2):**
Technique, Juridique, Financier, Marketing, RH/Parcours, Commercial, Sécurité & Confidentialité, RGPD

**Advanced agents (Phase 3+):**
Prompt Engineer, Compétences/Skills, Chef de projet, UX/UI, Prospective/Tendances, Recherche officielle, Brevets, Base de données/Mémoire, API/Automatisation, Documentation

## Standard Response Format

Every agent response must include these sections:
1. Demande corrigée
2. Objectif détecté
3. Type de contenu détecté
4. Agents activés
5. Compétences détectées / manquantes
6. Analyse principale
7. Actions appliquées
8. Livrable final
9. Rapport automatique
10. Sources officielles à vérifier
11. Limites et niveau de confiance
12. Résumé du produit final

## Development Roadmap

- **Phase 1 — Noyau** : Orchestrator, file detection, linguistic correction, auto-report, quality control
- **Phase 2 — Agents métiers** : Technical, legal, financial, marketing, HR, commercial, security agents
- **Phase 3 — Automatisation** : n8n + Supabase integration, form intake, storage, exports
- **Phase 4 — Recherche** : Official sources, competitive intelligence, patent search, citations
- **Phase 5 — SaaS** : User accounts, freemium tiers, frontend UI, documentation, support
- **Phase 6 — Multi-agents avancé** : CrewAI crews, LangGraph state machines, observability

## Output Formats

The platform must support export in: TXT, Markdown, PDF, DOCX, JSON, CSV, HTML, ZIP.

## Key Conventions

- **Confidence levels**: Always attach a confidence level (élevé / moyen / faible) to analyses and indicate what would need human verification.
- **Complementary logic**: Never force a binary choice between two compatible options — activate both.
- **Non-clinical analysis**: Psycholinguistic/tone analysis must remain non-clinical, limited to observable text signals, with no medical or psychological diagnosis.
- **GDPR**: Sensitive files must be anonymized before external processing. User consent, data retention, and deletion workflows are required before production launch.
- **Source classification**: Distinguish official sources (canonical texts, institutional documents, recognized authorities) from unofficial ones (oral traditions, alternative hypotheses, popular narratives). Always label the status: well-attested / probable / possible / speculative / legendary.

## Prompt Libraries in This Repository

The `prompts/` directory stores reusable operational system prompts:

| File | Description |
|---|---|
| `plateforme_aide_humanitaire_professionnelle.md` | **Humanitarian & professional aid platform** — 12 specialized agents covering employment, housing, legal orientation, health access, social resources, CV/cover letter writing, non-clinical psychosocial support, and multilingual communication. Includes emergency numbers, ethical rules, action plan format, and Supabase schema extension. |
| `ecosysteme_investissement_complet.md` | **Investment ecosystem** — 58 investment means ranked from hardest to easiest (score /10 on capital, knowledge, time, risk, complexity), 9 tax wrappers, 5-layer ecosystem (roots, soil, trunk, branches, canopy) with flows and "ET" symbioses, level-up rules, life-stage paths, 12 agents, anti-fraud and compliance rules, LangGraph state machine, Supabase extension. Educational only, never personalized investment advice. |
| `Concepteur_IA_multi_agents_complet` | Master system prompt for the full platform |
| `Prompt_Ultime_Creation_Livres_IA` | Book generation pipeline (all genres, KDP-ready) |
| `prompt_atlas_spiritualites_religions_traditions` | World spiritualities comparative atlas |
| `version_prompt_operationnel_plateforme_ia_multi_agents` | Short operational system prompt |
| Domain-specific prompts | Financial sciences, public administration, general culture |

## Humanitarian Platform — Additional Supabase Tables

This module extends the base schema with:
- `beneficiaires` — profile, situation, language, location
- `dossiers` — identified needs, activated agents, follow-up status
- `ressources_locales` — services and organizations indexed by department/region
- `documents_produits` — generated CVs, letters, administrative documents
- `plans_action` — steps, deadlines, status (done / in progress / to do)

## Autonomous Agent Factory

- **Purpose**: `server/fabrique/` creates agents and sub-agents from a mission with no human in the loop (mode "Mission autonome approuvée", scope in `agents/MISSION.md`). Run `cd server && npm run fabrique -- mission "<texte>"`; tests: `npm test` (mock client, no API call; runs `server/test` and `server/fabrique/test`).
- **Single source**: `agents/agents.json`. `registre.csv`, `fiches/*.md` and `exports/claude-code/*.md` are generated from it by `npm run fabrique -- verifier` — never edit them by hand. `journal.jsonl` and `missions/*.md` are appended by runs.
- **The factory is itself made of registered agents**: AG-2026-001 fabrique-agents (.1 analyste-mission, .2 redacteur-fiches) and AG-2026-002 qa-agents (.1 revue-securite-prompts). Their system prompts live in agents.json; JSON schemas and guardrails live in code (`pipeline.js`, `regles.js`).
- **Anonymization**: one module for the whole server, `server/src/lib/anonymize.js` (reversible tokens `[EMAIL_1]`…, secrets included); `fabrique/regles.js` re-exports it.
- **Hard rules (code, not prompts)**: IDs `AG-AAAA-NNN` / `.n`; ≤3 agents per mission, ≤2 sub-agents per agent, ≤3 models, depth ≤2 (a sub-agent never gets the `deleguer` tool); input anonymized before any API call; no secret in any entry; QA judge runs on a different model than the tested agent (`modeleJuge`); 2 failed tests → Suspendu.
- **Statuses**: auto-created agents reach at most **Testé (N3)**. Agents needing access beyond `entrees_fournies` / `deleguer_sous_agents` stay **Proposé (N1)** until the user agrees. Only a human sets **En service**, with N4 proof.
- **Safety stops**: `FABRIQUE_ACTIVE=0` (kill switch, re-read before each call), `FABRIQUE_MAX_APPELS`, `FABRIQUE_PLAFOND_USD`; sensitive data or a mission against KIJ rules stops after analysis.
- **Models**: catalogue in `server/fabrique/config.js` (Opus 5.5, Sonnet 5.5, Haiku 5.5) with prices to re-verify; server-side refusal fallback on Opus and Sonnet only.

- **Phase 1 core in production code**: `server/src/` (`/analyze`: detection AG-2026-003.1, linguistics AG-2026-003.2, report AG-2026-004, quality AG-2026-002.2, orchestration AG-2026-003 in code). The server reads these agents' prompts, models and statuses from `agents/agents.json`; schemas stay in `server/src/agents/`. Change a prompt in the registry, then run `npm run fabrique -- verifier`.

- **Palier 3 storage (ready, not connected)**: `server/src/lib/stockage.js` (Supabase REST when `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are set, memory otherwise), `coffre.js` (AES-256-GCM, key derived from a 24-char code given to the person; the database only gets the code's SHA-256), `conservation.js` (consent, retention `KIJ_CONSERVATION_JOURS`, deletion). Schema: `supabase/migrations/`. Nothing is stored without the person's checkbox; the journal never holds text, file names or IPs.

Additional Supabase tables (to come): `agents_registre`, `agents_missions`, `agents_tests`, `agents_journal`.

## Investment Ecosystem Module

- **Single data source**: `site/js/investissement-data.js` holds the ranked means, criteria, levels, foundations and wrappers. The page `site/investissement.html` (rendered by `site/js/investissement.js`) and the ranking tables in `prompts/ecosysteme_investissement_complet.md` both come from it — update the data file first, then run `node scripts/generer_tables_investissement.js` to regenerate the prompt tables (it also checks), keeping the order strictly from hardest to easiest.
- **Scoring**: five criteria scored 0–2 (half points allowed), summed to /10; levels N5 (≥ 8.5) down to N0 (≤ 1). Flag "⚠️ piège" means easy to access but hard to succeed at.
- **Regulatory figures** (ceilings, rates, tax rules) are reference values to re-verify before use; never state a regulated savings rate without checking an official source.
- **Safety**: users in financial difficulty are routed to foundations and the humanitarian module, never to risky products.

Additional Supabase tables: `profils_investisseurs`, `moyens_investissement`, `enveloppes`, `ecosystemes`, `plans_investissement`, `verifications_conformite`, `valeurs_reglementaires`.
