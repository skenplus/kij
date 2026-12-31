// Étape B : AG-2026-003.1 detection-contenu — classe le contenu avec un niveau de confiance.

import { NIVEAUX_CONFIANCE } from "../lib/format.js";

export const TYPES_CONTENU = ["cv", "lettre", "contrat", "rapport", "facture", "code", "tableau", "courriel", "autre"];

const EXTRAIT_MAX = 6000; // le début du document suffit pour le classer

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["type", "sous_type", "langue", "indices", "confiance"],
  properties: {
    type: { type: "string", enum: TYPES_CONTENU },
    sous_type: { type: "string" },
    langue: { type: "string" },
    indices: { type: "array", items: { type: "string" } },
    confiance: { type: "string", enum: NIVEAUX_CONFIANCE },
  },
};

export async function detecterContenu(texteAnonyme, { ask, agent, extension }) {
  const entete = extension ? `Extension du fichier : ${extension}\n\n` : "";
  return ask({
    system: agent.prompt,
    user: `${entete}--- Contenu à classer ---\n${texteAnonyme.slice(0, EXTRAIT_MAX)}`,
    schema: SCHEMA,
    model: agent.modele,
    effort: agent.effort,
    maxTokens: 4000,
  });
}

export function decrireDetection(d, genre) {
  const fichier = genre && genre !== "texte saisi" ? ` Fichier : ${genre}.` : "";
  const sous = d.sous_type ? ` (${d.sous_type})` : "";
  const indices = d.indices?.length ? ` Indices : ${d.indices.join(" ; ")}.` : "";
  return `${d.type}${sous} — niveau de confiance : ${d.confiance}. Langue : ${d.langue}.${indices}${fichier}`;
}
