// Conservation d'un résultat d'analyse, seulement si la personne l'a demandé (case cochée).
// RGPD : accord daté et versionné, durée limitée, suppression à tout moment avec le code,
// contenu chiffré avec une clé que seul le code permet de retrouver.

import { chiffrer, codeValide, dechiffrer, identifiantDepuisCode, nouveauCode } from "./coffre.js";

export const CONSERVATION_JOURS = 30;
export const CONSERVATION_JOURS_MAX = 90;
// Version du texte d'accord affiché sous la case à cocher ; la changer quand ce texte change.
export const MENTION_VERSION = "2027-01-01";

export function joursDeConservation(valeur) {
  const n = Number(valeur);
  return Number.isInteger(n) && n >= 1 && n <= CONSERVATION_JOURS_MAX ? n : CONSERVATION_JOURS;
}

export async function conserverResultat(stockage, reponse, { mode, typeContenu = null, jours = CONSERVATION_JOURS, maintenant = Date.now() }) {
  const code = nouveauCode();
  const cree = new Date(maintenant);
  const expire = new Date(maintenant + jours * 24 * 60 * 60 * 1000);
  await stockage.enregistrerAnalyse({
    id: identifiantDepuisCode(code),
    ...chiffrer({ confiance: reponse.confiance, sections: reponse.sections }, code),
    confiance: reponse.confiance,
    type_contenu: typeContenu,
    mode,
    consentement_le: cree.toISOString(),
    mention_version: MENTION_VERSION,
    cree_le: cree.toISOString(),
    expire_le: expire.toISOString(),
  });
  return { code, expire_le: expire.toISOString(), jours };
}

export async function retrouverResultat(stockage, code) {
  if (!codeValide(code)) return null;
  const ligne = await stockage.lireAnalyse(identifiantDepuisCode(code));
  if (!ligne) return null;
  const { confiance, sections } = dechiffrer(ligne, code);
  return { confiance, sections, expire_le: ligne.expire_le };
}

export async function supprimerResultat(stockage, code) {
  if (!codeValide(code)) return false;
  return stockage.supprimerAnalyse(identifiantDepuisCode(code));
}
