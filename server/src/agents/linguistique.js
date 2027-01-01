// AG-2026-003.2 linguistique — corrige orthographe, grammaire, ponctuation, style et clarté.
// Le prompt vient du registre (agents/agents.json) ; le schéma reste ici.

import { anonymize, restore } from "../lib/anonymize.js";
import { buildReponse, NIVEAUX_CONFIANCE } from "../lib/format.js";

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
    confiance: { type: "string", enum: NIVEAUX_CONFIANCE },
    limites: { type: "string" },
  },
};

export function appelerLinguistique(texteAnonyme, { ask, agent }) {
  return ask({
    system: agent.prompt,
    user: texteAnonyme,
    schema: SCHEMA,
    model: agent.modele,
    effort: agent.effort,
  });
}

export function resumerCorrections(corrections) {
  if (!corrections.length) return "Aucune correction nécessaire.";
  const compte = {};
  for (const c of corrections) compte[c.type] = (compte[c.type] || 0) + 1;
  const detail = Object.entries(compte)
    .map(([type, n]) => `${type} : ${n}`)
    .join(", ");
  return `${corrections.length} correction(s) — ${detail}.`;
}

export function decrireAnonymisation(compteurs) {
  const liste = Object.entries(compteurs).map(([type, n]) => `${n} ${type.toLowerCase()}`);
  return liste.length
    ? `Données personnelles masquées avant l'envoi à l'IA puis remises : ${liste.join(", ")}.`
    : "Aucune donnée personnelle détectée (e-mails, téléphones, IBAN, n° de sécurité sociale, cartes, secrets).";
}

export function listerCorrections(corrections, max = 30) {
  const lignes = corrections
    .slice(0, max)
    .map((c) => `« ${c.avant} » → « ${c.apres} » (${c.type}) : ${c.explication}`);
  if (corrections.length > max) lignes.push(`… et ${corrections.length - max} autre(s) correction(s).`);
  return lignes;
}

// Mode « correction » : l'agent Linguistique seul, réponse en 12 sections.
export async function corrigerTexte(texteOriginal, { ask, agent }) {
  const { texte, table, compteurs } = anonymize(texteOriginal);
  const r = await appelerLinguistique(texte, { ask, agent });

  const corrections = r.corrections.map((c) => ({
    ...c,
    avant: restore(c.avant, table),
    apres: restore(c.apres, table),
  }));
  const texteCorrige = restore(r.texte_corrige, table);
  const resume = resumerCorrections(corrections);

  return buildReponse(
    {
      demande_corrigee: texteCorrige,
      objectif_detecte: restore(r.objectif_detecte, table),
      type_contenu: r.type_contenu,
      agents_actives: `Anonymisation RGPD (code), Linguistique ${agent.id} (${agent.modele}).`,
      competences:
        "Détectées : orthographe, grammaire, ponctuation, style, clarté. " +
        "Non activées dans ce mode : détection du contenu, rapport automatique, contrôle qualité (mode « complet »).",
      analyse_principale: resume,
      actions_appliquees: [decrireAnonymisation(compteurs), ...listerCorrections(corrections)].join("\n"),
      livrable_final: texteCorrige,
      rapport_automatique: `Texte de type « ${r.type_contenu} » relu par l'agent Linguistique. ${resume}`,
      sources:
        "Aucune source externe consultée. Pour vérifier une règle : dictionnaires Le Robert ou Larousse, " +
        "Banque de dépannage linguistique de l'Office québécois de la langue française.",
      limites_confiance: `Niveau de confiance : ${r.confiance}. ${restore(r.limites, table)}`,
      resume: `Texte corrigé de ${texteCorrige.length} caractères. ${resume}`,
    },
    r.confiance
  );
}
