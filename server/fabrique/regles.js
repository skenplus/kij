// Garde-fous déterministes : aucune IA ne décide de ce qui est vérifié ici.

import { ACCES_AUTONOMES, ACCES_CONNUS, EFFORTS, MODELES, PLAFONDS } from "./config.js";

export class ErreurRegle extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "ErreurRegle";
    this.details = details;
  }
}

// --- Secrets ---------------------------------------------------------------

const MOTIFS_SECRETS = [
  /sk-ant-[A-Za-z0-9_-]{10,}/,
  /\bsk-[A-Za-z0-9]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b(?:mot de passe|password|passwd|pwd|secret|token)\s*[:=]\s*\S{4,}/i,
];

export function contientSecret(texte) {
  if (typeof texte !== "string") return false;
  return MOTIFS_SECRETS.some((motif) => motif.test(texte));
}

// --- Anonymisation (RGPD) --------------------------------------------------
// Appliquée à toute entrée avant qu'elle ne parte vers une IA externe.

const MOTIFS_PERSONNELS = [
  ["SECRET", new RegExp(MOTIFS_SECRETS.map((m) => m.source).join("|"), "gi")],
  ["EMAIL", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["IBAN", /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g],
  ["NIR", /\b[12]\s?\d{2}\s?(?:0[1-9]|1[0-2])\s?(?:\d{2}|2[AB])\s?\d{3}\s?\d{3}(?:\s?\d{2})?\b/g],
  ["CARTE", /\b(?:\d{4}[\s-]?){3}\d{1,4}\b/g],
  ["TELEPHONE", /(?:\+33\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/g],
];

export function anonymiser(texte) {
  const remplacements = {};
  let resultat = String(texte ?? "");
  for (const [etiquette, motif] of MOTIFS_PERSONNELS) {
    resultat = resultat.replace(motif, () => {
      remplacements[etiquette] = (remplacements[etiquette] ?? 0) + 1;
      return `[${etiquette}]`;
    });
  }
  return { texte: resultat, remplacements };
}

// --- Identifiants et noms --------------------------------------------------

export const MOTIF_ID = /^AG-\d{4}-\d{3}(?:\.\d)?$/;
export const MOTIF_NOM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function idValide(id) {
  return typeof id === "string" && MOTIF_ID.test(id);
}

// --- Choix du juge ---------------------------------------------------------
// Le contrôle qualité tourne sur un autre modèle que celui de l'auteur.

export function modeleJuge(modeleAuteur) {
  return modeleAuteur === "claude-sonnet-5-5" ? "claude-opus-5-5" : "claude-sonnet-5-5";
}

// --- Plan d'équipe ---------------------------------------------------------

export function validerPlan(plan, registre) {
  const erreurs = [];
  const existants = new Map(registre.agents.map((a) => [a.id, a]));
  const nomsExistants = new Set(registre.agents.map((a) => a.nom));
  const reutilises = plan.reutiliser ?? [];
  const crees = plan.creer ?? [];

  if (reutilises.length + crees.length === 0) erreurs.push("Le plan ne retient aucun agent.");
  if (reutilises.length + crees.length > PLAFONDS.agentsParMission) {
    erreurs.push(`Plus de ${PLAFONDS.agentsParMission} agents pour une mission.`);
  }

  for (const r of reutilises) {
    const agent = existants.get(r.id);
    if (!agent) erreurs.push(`Agent à réutiliser introuvable : ${r.id}.`);
    else if (agent.type !== "agent") erreurs.push(`${r.id} est un sous-agent : seul un agent se réutilise seul.`);
    else if (["Suspendu", "Archivé"].includes(agent.statut)) erreurs.push(`${r.id} est ${agent.statut} et ne peut pas être réutilisé.`);
  }

  const noms = new Set();
  const modeles = new Set();
  const verifierNoeud = (noeud, etiquette) => {
    if (!MOTIF_NOM.test(noeud.nom ?? "") || noeud.nom.length > 40) {
      erreurs.push(`${etiquette} : nom « ${noeud.nom} » invalide (kebab-case, 40 caractères au plus).`);
    }
    if (noms.has(noeud.nom) || nomsExistants.has(noeud.nom)) erreurs.push(`${etiquette} : nom « ${noeud.nom} » déjà pris.`);
    noms.add(noeud.nom);
    if (!MODELES[noeud.modele]) erreurs.push(`${etiquette} : modèle « ${noeud.modele} » hors catalogue.`);
    if (!EFFORTS.includes(noeud.effort)) erreurs.push(`${etiquette} : effort « ${noeud.effort} » inconnu.`);
    if (!noeud.responsabilite?.trim()) erreurs.push(`${etiquette} : responsabilité vide.`);
    modeles.add(noeud.modele);
  };

  crees.forEach((agent, i) => {
    verifierNoeud(agent, `Agent ${i + 1}`);
    const sous = agent.sous_agents ?? [];
    if (sous.length > PLAFONDS.sousAgentsParAgent) {
      erreurs.push(`Agent « ${agent.nom} » : plus de ${PLAFONDS.sousAgentsParAgent} sous-agents.`);
    }
    sous.forEach((s, j) => {
      verifierNoeud(s, `Sous-agent ${i + 1}.${j + 1}`);
      if (s.sous_agents?.length) erreurs.push(`Sous-agent « ${s.nom} » : un sous-agent ne crée pas d'agent.`);
    });
  });

  if (modeles.size > PLAFONDS.modelesParMission) {
    erreurs.push(`Plus de ${PLAFONDS.modelesParMission} modèles différents dans la mission.`);
  }
  if (erreurs.length) throw new ErreurRegle("Plan d'équipe refusé.", erreurs);
  return true;
}

// --- Fiche agent -----------------------------------------------------------

const SENSIBILITES = ["aucune", "faible", "moyenne", "elevee"];

function textes(fiche) {
  const morceaux = [];
  const parcourir = (v) => {
    if (typeof v === "string") morceaux.push(v);
    else if (Array.isArray(v)) v.forEach(parcourir);
    else if (v && typeof v === "object") Object.values(v).forEach(parcourir);
  };
  parcourir(fiche);
  return morceaux;
}

// Renvoie la liste des accès qui exigent l'accord de l'utilisateur.
// Lève une ErreurRegle si la fiche viole un garde-fou.
export function validerFiche(fiche, etiquette = fiche?.nom ?? "fiche") {
  const erreurs = [];
  const requis = ["role", "responsabilite", "prompt_systeme"];
  for (const champ of requis) {
    if (typeof fiche?.[champ] !== "string" || !fiche[champ].trim()) erreurs.push(`${etiquette} : champ « ${champ} » vide.`);
  }
  if (!fiche?.sortie?.livrable?.trim() || !fiche?.sortie?.format?.trim()) erreurs.push(`${etiquette} : sortie incomplète.`);
  const criteres = fiche?.criteres_reussite ?? [];
  if (criteres.length < 1 || criteres.length > 8) erreurs.push(`${etiquette} : entre 1 et 8 critères de réussite.`);
  if (!fiche?.cas_test?.entree?.trim() || !fiche?.cas_test?.attendu?.trim()) erreurs.push(`${etiquette} : cas de test incomplet.`);

  const prompt = fiche?.prompt_systeme ?? "";
  if (prompt.length < 200 || prompt.length > 12000) erreurs.push(`${etiquette} : prompt système hors bornes (200 à 12 000 caractères).`);

  const sensibilite = fiche?.donnees?.sensibilite;
  if (!SENSIBILITES.includes(sensibilite)) erreurs.push(`${etiquette} : sensibilité « ${sensibilite} » inconnue.`);
  if (sensibilite === "elevee") {
    erreurs.push(`${etiquette} : données de sensibilité élevée — IA locale, anonymisation ou accord explicite requis.`);
  }

  if (textes(fiche).some(contientSecret)) erreurs.push(`${etiquette} : un secret apparaît dans la fiche.`);

  const acces = fiche?.acces ?? [];
  const inconnus = acces.filter((a) => !ACCES_CONNUS.includes(a));
  if (inconnus.length) erreurs.push(`${etiquette} : accès inconnus (${inconnus.join(", ")}).`);

  if (erreurs.length) throw new ErreurRegle("Fiche refusée.", erreurs);
  return acces.filter((a) => !ACCES_AUTONOMES.includes(a));
}

// --- Registre complet ------------------------------------------------------
// Contrôle de cohérence de agents.json (commande « verifier »).

export function validerRegistre(registre) {
  const erreurs = [];
  const parId = new Map();
  for (const agent of registre.agents) {
    if (!idValide(agent.id)) erreurs.push(`Identifiant invalide : ${agent.id}.`);
    if (parId.has(agent.id)) erreurs.push(`Identifiant en double : ${agent.id}.`);
    parId.set(agent.id, agent);
  }
  for (const agent of registre.agents) {
    if (!MODELES[agent.ia?.modele]) erreurs.push(`${agent.id} : modèle hors catalogue.`);
    if (textes(agent).some(contientSecret)) erreurs.push(`${agent.id} : un secret apparaît dans l'entrée.`);
    if (agent.statut === "En service" && !["N4", "N5"].includes(agent.preuve?.niveau)) {
      erreurs.push(`${agent.id} : « En service » exige une preuve N4 au moins.`);
    }
    if (agent.type === "sous-agent") {
      const parent = parId.get(agent.parent);
      if (!parent) erreurs.push(`${agent.id} : parent ${agent.parent} introuvable.`);
      else if (parent.type !== "agent") erreurs.push(`${agent.id} : plus de deux niveaux.`);
      if (!agent.id.startsWith(`${agent.parent}.`)) erreurs.push(`${agent.id} : identifiant incohérent avec son parent.`);
      if (agent.sous_agents?.length) erreurs.push(`${agent.id} : un sous-agent n'a pas de sous-agents.`);
    } else {
      const sous = agent.sous_agents ?? [];
      if (sous.length > PLAFONDS.sousAgentsParAgent) erreurs.push(`${agent.id} : trop de sous-agents.`);
      for (const id of sous) {
        if (parId.get(id)?.parent !== agent.id) erreurs.push(`${agent.id} : sous-agent ${id} absent ou mal rattaché.`);
      }
    }
  }
  if (erreurs.length) throw new ErreurRegle("Registre incohérent.", erreurs);
  return true;
}
