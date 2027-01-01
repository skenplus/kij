// Format de réponse standard en 12 sections (voir CLAUDE.md).

export const SECTIONS = [
  { id: "demande_corrigee", titre: "Demande corrigée" },
  { id: "objectif_detecte", titre: "Objectif détecté" },
  { id: "type_contenu", titre: "Type de contenu détecté" },
  { id: "agents_actives", titre: "Agents activés" },
  { id: "competences", titre: "Compétences détectées / manquantes" },
  { id: "analyse_principale", titre: "Analyse principale" },
  { id: "actions_appliquees", titre: "Actions appliquées" },
  { id: "livrable_final", titre: "Livrable final" },
  { id: "rapport_automatique", titre: "Rapport automatique" },
  { id: "sources", titre: "Sources officielles à vérifier" },
  { id: "limites_confiance", titre: "Limites et niveau de confiance" },
  { id: "resume", titre: "Résumé du produit final" },
];

export const NIVEAUX_CONFIANCE = ["élevé", "moyen", "faible"];

const VIDE = "Non applicable à cette étape.";

export function buildReponse(contenus, confiance) {
  return {
    confiance: NIVEAUX_CONFIANCE.includes(confiance) ? confiance : "faible",
    sections: SECTIONS.map(({ id, titre }) => {
      const contenu = contenus[id];
      return { id, titre, contenu: typeof contenu === "string" && contenu.trim() ? contenu : VIDE };
    }),
  };
}

export function isReponseValide(reponse) {
  return (
    reponse != null &&
    NIVEAUX_CONFIANCE.includes(reponse.confiance) &&
    Array.isArray(reponse.sections) &&
    reponse.sections.length === SECTIONS.length &&
    reponse.sections.every(
      (s, i) => s.id === SECTIONS[i].id && typeof s.contenu === "string" && s.contenu.trim().length > 0
    )
  );
}
