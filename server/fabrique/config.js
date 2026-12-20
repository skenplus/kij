// Configuration de la fabrique autonome d'agents KIJ.
// Les valeurs chiffrées (modèles, prix) sont des repères à revérifier sur la
// documentation officielle d'Anthropic avant tout usage en production.

import path from "node:path";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));

// Dossier du Registre des agents (agents.json, registre.csv, fiches, journal).
export const DOSSIER_REGISTRE = process.env.FABRIQUE_REGISTRE
  ? path.resolve(process.env.FABRIQUE_REGISTRE)
  : path.resolve(ICI, "../../agents");

// Repères vérifiés le 2026-12-20 sur la table des modèles du skill claude-api
// (cache du 2026-11-03). Prix en dollars par million de jetons.
export const VERIFIE_LE = "2026-12-20";
export const SOURCE_MODELES = "Table des modèles du skill claude-api (cache du 2026-11-03)";

export const MODELES = {
  "claude-opus-5-5": { nom: "Claude Opus 5.5", entree: 4, sortie: 20, lecture_cache: 0.2, fallbacks: true, claude_code: "opus" },
  "claude-sonnet-5-5": { nom: "Claude Sonnet 5.5", entree: 2, sortie: 10, lecture_cache: 0.1, fallbacks: true, claude_code: "sonnet" },
  // Pas de repli côté serveur pour Haiku 5.5 : ne jamais lui envoyer `fallbacks`.
  "claude-haiku-5-5": { nom: "Claude Haiku 5.5", entree: 0.1, sortie: 0.5, lecture_cache: 0.01, fallbacks: false, claude_code: "haiku" },
};

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

// Plafonds de composition (skill fabrique-agents, étape 3).
export const PLAFONDS = {
  agentsParMission: 3,
  sousAgentsParAgent: 2,
  modelesParMission: 3,
  profondeur: 2, // agent, puis sous-agent ; un sous-agent ne délègue à personne
  toursExecution: 8, // tours d'outils au plus pour un agent qui délègue
  echecsAvantSuspension: 2,
};

// Accès qu'un agent créé sans intervention humaine peut recevoir.
// Tout autre accès exige l'accord de l'utilisateur (garde-fou 6).
export const ACCES_AUTONOMES = ["entrees_fournies", "deleguer_sous_agents"];
export const ACCES_CONNUS = [
  ...ACCES_AUTONOMES,
  "recherche_web",
  "depot_code",
  "fichiers_utilisateur",
  "messagerie",
  "donnees_personnelles",
  "declenchement_automatique",
  "production",
];

// Identifiants des agents de la fabrique (graine du Registre).
export const AGENTS_FABRIQUE = {
  orchestrateur: "AG-2026-001",
  analyste: "AG-2026-001.1",
  redacteur: "AG-2026-001.2",
  qa: "AG-2026-002",
  revueSecurite: "AG-2026-002.1",
};

function entier(valeur, defaut) {
  const n = Number.parseInt(valeur ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : defaut;
}

function decimal(valeur, defaut) {
  const n = Number.parseFloat(valeur ?? "");
  return Number.isFinite(n) && n > 0 ? n : defaut;
}

// Lu à chaque appel pour que l'interrupteur agisse sans redémarrage du code appelant.
export function lireLimites(env = process.env) {
  return {
    active: env.FABRIQUE_ACTIVE !== "0",
    maxAppels: entier(env.FABRIQUE_MAX_APPELS, 60),
    plafondUsd: decimal(env.FABRIQUE_PLAFOND_USD, 3),
    maxTokens: entier(env.FABRIQUE_MAX_TOKENS, 32000),
  };
}
