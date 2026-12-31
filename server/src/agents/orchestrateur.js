// Étape C : AG-2026-003 noyau-analyse — l'enchaînement est fait par le code, dans l'ordre
// décrit par le prompt de l'agent : anonymisation → détection et linguistique (en parallèle)
// → rapport → qualité, avec une seule relance du rapport si la qualité est « faible ».

import { verifierExecutables, decrireAgent } from "../lib/agents.js";
import { anonymize, restore } from "../lib/anonymize.js";
import { buildReponse } from "../lib/format.js";
import { detecterContenu, decrireDetection } from "./detection.js";
import {
  appelerLinguistique,
  decrireAnonymisation,
  listerCorrections,
  resumerCorrections,
} from "./linguistique.js";
import { redigerRapport } from "./rapport.js";
import { controlerRapport } from "./qualite.js";

const ROLES = ["orchestrateur", "detection", "linguistique", "rapport", "qualite"];
const APERCU = 600;

const puces = (liste) => liste.map((x) => `- ${x}`).join("\n");

export async function analyserDocument({ texte, genre = "texte saisi", extension, tronque = false }, { ask, agents }) {
  verifierExecutables(agents, ROLES);

  const { texte: anonyme, table, compteurs } = anonymize(texte);
  const r = (valeur) => restore(valeur, table);

  const [detection, ling] = await Promise.all([
    detecterContenu(anonyme, { ask, agent: agents.detection, extension }),
    appelerLinguistique(anonyme, { ask, agent: agents.linguistique }),
  ]);

  const entree = { texte: ling.texte_corrige, detection, objectif: ling.objectif_detecte };
  let rapport = await redigerRapport(entree, { ask, agent: agents.rapport });
  let qualite = await controlerRapport({ source: anonyme, rapport }, { ask, agent: agents.qualite });

  let relance = false;
  if (qualite.confiance === "faible") {
    relance = true;
    rapport = await redigerRapport(entree, { ask, agent: agents.rapport, qualite });
    qualite = await controlerRapport({ source: anonyme, rapport }, { ask, agent: agents.qualite });
  }

  const corrections = ling.corrections.map((c) => ({ ...c, avant: r(c.avant), apres: r(c.apres) }));
  const texteCorrige = r(ling.texte_corrige);
  const resumeCorrections = resumerCorrections(corrections);
  const plan = rapport.plan_action.map((a) => `[${a.priorite}] ${r(a.action)} — ${a.echeance}`);

  const limites = [
    `Niveau de confiance : ${qualite.confiance} (contrôle qualité ${agents.qualite.id}, sur un autre modèle que le rapport). ${r(qualite.justification)}`,
    qualite.contradictions.length ? `Contradictions relevées :\n${puces(qualite.contradictions.map(r))}` : "",
    qualite.affirmations_non_etayees.length
      ? `Affirmations non étayées par le document :\n${puces(qualite.affirmations_non_etayees.map(r))}`
      : "",
    qualite.points_a_verifier.length ? `À vérifier par un humain :\n${puces(qualite.points_a_verifier.map(r))}` : "",
    `Limites du rapport : ${r(rapport.limites)}`,
    `Limites de la correction : ${r(ling.limites)}`,
    "L'anonymisation repose sur des motifs : les noms et les adresses postales ne sont pas masqués.",
    tronque ? "Document long : seuls les 20 000 premiers caractères ont été analysés." : "",
  ].filter(Boolean);

  return buildReponse(
    {
      demande_corrigee:
        texteCorrige.length > APERCU
          ? `${texteCorrige.slice(0, APERCU)}… (texte corrigé complet dans le livrable final)`
          : texteCorrige,
      objectif_detecte: r(ling.objectif_detecte),
      type_contenu: decrireDetection(detection, genre),
      agents_actives: [
        "Anonymisation RGPD (code)",
        `${decrireAgent(agents.detection)} et ${decrireAgent(agents.linguistique)}, en parallèle`,
        decrireAgent(agents.rapport) + (relance ? ", relancé une fois" : ""),
        decrireAgent(agents.qualite),
        `Enchaînement : ${agents.orchestrateur.nom} ${agents.orchestrateur.id} (code)`,
      ].join(" ; "),
      competences:
        `Détectées : ${rapport.competences_detectees.map(r).join(", ") || "aucune"}.\n` +
        `Manquantes : ${rapport.competences_manquantes.map(r).join(", ") || "aucune"}.`,
      analyse_principale:
        r(rapport.analyse_principale) +
        (rapport.points_cles.length ? `\n\nPoints clés :\n${puces(rapport.points_cles.map(r))}` : ""),
      actions_appliquees: [
        decrireAnonymisation(compteurs),
        `Correction : ${resumeCorrections}`,
        ...listerCorrections(corrections),
        relance ? "Rapport relancé une fois après un contrôle qualité « faible »." : "",
      ]
        .filter(Boolean)
        .join("\n"),
      livrable_final: texteCorrige,
      rapport_automatique:
        `Résumé : ${r(rapport.resume_executif)}` + (plan.length ? `\n\nPlan d'action :\n${puces(plan)}` : ""),
      sources: rapport.sources_a_verifier.length
        ? puces(
            rapport.sources_a_verifier.map(
              (s) => `${r(s.reference)} — ${s.officielle ? "source officielle" : "source non officielle"}, ${s.statut}`
            )
          )
        : "Aucune source citée. Vérifier les faits importants auprès d'une source officielle.",
      limites_confiance: limites.join("\n\n"),
      resume:
        `Document de type « ${detection.type} » (${texte.length} caractères) analysé par quatre agents. ` +
        `${resumeCorrections} ${plan.length} action(s) proposée(s). Confiance : ${qualite.confiance}.`,
    },
    qualite.confiance
  );
}

// Image : signalée seulement, aucune IA n'est appelée (l'analyse d'image viendra avec Gemini).
export function signalerImage({ extension }) {
  return buildReponse(
    {
      type_contenu: `image (${extension}), signalée seulement.`,
      agents_actives: "Aucun : les images ne sont pas encore analysées.",
      competences: "Manquante : analyse d'image (prévue avec Gemini, en phase Recherche).",
      analyse_principale: "Le fichier est une image. Son contenu n'a pas été analysé et n'a été envoyé à aucune IA.",
      limites_confiance:
        "Niveau de confiance : faible. Pour une analyse maintenant, collez le texte de l'image ou envoyez un PDF ou un DOCX.",
      resume: "Image reçue, non analysée.",
    },
    "faible"
  );
}
