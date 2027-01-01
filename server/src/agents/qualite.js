// Étape C : AG-2026-002.2 qualite-analyses — relit le rapport face à la source,
// sur un autre modèle que l'auteur du rapport.

import { NIVEAUX_CONFIANCE } from "../lib/format.js";

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["coherent", "contradictions", "affirmations_non_etayees", "points_a_verifier", "confiance", "justification"],
  properties: {
    coherent: { type: "boolean" },
    contradictions: { type: "array", items: { type: "string" } },
    affirmations_non_etayees: { type: "array", items: { type: "string" } },
    points_a_verifier: { type: "array", items: { type: "string" } },
    confiance: { type: "string", enum: NIVEAUX_CONFIANCE },
    justification: { type: "string" },
  },
};

export function controlerRapport({ source, rapport }, { ask, agent }) {
  const user =
    `--- Document source (données personnelles masquées) ---\n${source}\n\n` +
    `--- Rapport à relire ---\n${JSON.stringify(rapport, null, 2)}`;
  return ask({ system: agent.prompt, user, schema: SCHEMA, model: agent.modele, effort: agent.effort });
}
