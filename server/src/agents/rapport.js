// Étape C : AG-2026-004 rapport-automatique — résumé pour décideur, analyse, plan d'action.

import { NIVEAUX_CONFIANCE } from "../lib/format.js";

export const ECHEANCES = ["aujourd'hui", "30 jours", "moyen terme"];
export const PRIORITES = ["haute", "moyenne", "basse"];
export const STATUTS_SOURCE = ["bien établi", "probable", "possible", "spéculatif", "légendaire"];

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "resume_executif",
    "analyse_principale",
    "points_cles",
    "plan_action",
    "competences_detectees",
    "competences_manquantes",
    "sources_a_verifier",
    "confiance",
    "limites",
  ],
  properties: {
    resume_executif: { type: "string" },
    analyse_principale: { type: "string" },
    points_cles: { type: "array", items: { type: "string" } },
    plan_action: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["action", "echeance", "priorite"],
        properties: {
          action: { type: "string" },
          echeance: { type: "string", enum: ECHEANCES },
          priorite: { type: "string", enum: PRIORITES },
        },
      },
    },
    competences_detectees: { type: "array", items: { type: "string" } },
    competences_manquantes: { type: "array", items: { type: "string" } },
    sources_a_verifier: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["reference", "officielle", "statut"],
        properties: {
          reference: { type: "string" },
          officielle: { type: "boolean" },
          statut: { type: "string", enum: STATUTS_SOURCE },
        },
      },
    },
    confiance: { type: "string", enum: NIVEAUX_CONFIANCE },
    limites: { type: "string" },
  },
};

function remarquesQualite(qualite) {
  if (!qualite) return "";
  const lignes = [
    ...qualite.contradictions.map((c) => `- Contradiction : ${c}`),
    ...qualite.affirmations_non_etayees.map((a) => `- Affirmation non étayée : ${a}`),
    `- Avis du contrôle qualité : ${qualite.justification}`,
  ];
  return `Remarques du contrôle qualité à corriger (relance unique) :\n${lignes.join("\n")}\n\n`;
}

export function redigerRapport({ texte, detection, objectif }, { ask, agent, qualite }) {
  const user =
    `Type de contenu détecté : ${detection.type}${detection.sous_type ? ` (${detection.sous_type})` : ""}, ` +
    `confiance ${detection.confiance}.\n` +
    `Objectif détecté : ${objectif}\n\n` +
    remarquesQualite(qualite) +
    `--- Document (corrigé, données personnelles masquées) ---\n${texte}`;
  return ask({ system: agent.prompt, user, schema: SCHEMA, model: agent.modele, effort: agent.effort });
}
