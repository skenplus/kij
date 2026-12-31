import { readFileSync } from "node:fs";
import { anonymize, restore } from "../lib/anonymize.js";
import { buildReponse } from "../lib/format.js";

const PROMPT = readFileSync(new URL("../../prompts/linguistique.md", import.meta.url), "utf8");

const TYPES = ["orthographe", "grammaire", "ponctuation", "style", "clarté"];

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["texte_corrige", "corrections", "objectif_detecte", "type_contenu", "confiance", "limites"],
  properties: {
    texte_corrige: { type: "string" },
    corrections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["avant", "apres", "type", "explication"],
        properties: {
          avant: { type: "string" },
          apres: { type: "string" },
          type: { type: "string", enum: TYPES },
          explication: { type: "string" },
        },
      },
    },
    objectif_detecte: { type: "string" },
    type_contenu: { type: "string" },
    confiance: { type: "string", enum: ["élevé", "moyen", "faible"] },
    limites: { type: "string" },
  },
};

function compterParType(corrections) {
  const compte = {};
  for (const c of corrections) compte[c.type] = (compte[c.type] || 0) + 1;
  return Object.entries(compte)
    .map(([type, n]) => `${type} : ${n}`)
    .join(", ");
}

function decrireAnonymisation(compteurs) {
  const liste = Object.entries(compteurs).map(([type, n]) => `${n} ${type.toLowerCase()}`);
  return liste.length
    ? `Données personnelles masquées avant l'envoi à l'IA puis remises : ${liste.join(", ")}.`
    : "Aucune donnée personnelle détectée (emails, téléphones, IBAN, n° de sécurité sociale, cartes).";
}

export async function corrigerTexte(texteOriginal, { ask }) {
  const { texte, table, compteurs } = anonymize(texteOriginal);
  const r = await ask({ system: PROMPT, user: texte, schema: SCHEMA });

  const corrections = r.corrections.map((c) => ({
    ...c,
    avant: restore(c.avant, table),
    apres: restore(c.apres, table),
  }));
  const texteCorrige = restore(r.texte_corrige, table);
  const n = corrections.length;
  const resumeCorrections = n ? `${n} correction(s) — ${compterParType(corrections)}.` : "Aucune correction nécessaire.";

  return buildReponse(
    {
      demande_corrigee: texteCorrige,
      objectif_detecte: r.objectif_detecte,
      type_contenu: r.type_contenu,
      agents_actives: "Anonymisation RGPD, Linguistique.",
      competences:
        "Détectées : orthographe, grammaire, ponctuation, style, clarté. " +
        "Manquantes à ce stade : détection de fichiers, rapport automatique, contrôle qualité (prévus aux étapes B et C).",
      analyse_principale: resumeCorrections,
      actions_appliquees: [
        decrireAnonymisation(compteurs),
        ...corrections.map((c) => `« ${c.avant} » → « ${c.apres} » (${c.type}) : ${c.explication}`),
      ].join("\n"),
      livrable_final: texteCorrige,
      rapport_automatique: `Texte de type « ${r.type_contenu} » relu par l'agent Linguistique. ${resumeCorrections}`,
      sources:
        "Aucune source externe consultée. Pour vérifier une règle : dictionnaires Le Robert ou Larousse, " +
        "Banque de dépannage linguistique de l'Office québécois de la langue française.",
      limites_confiance: `Niveau de confiance : ${r.confiance}. ${r.limites}`,
      resume: `Texte corrigé de ${texteCorrige.length} caractères. ${resumeCorrections}`,
    },
    r.confiance
  );
}
