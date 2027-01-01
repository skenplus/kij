// Fabrique autonome : mission → analyse → plan d'équipe → fiches → revue de
// sécurité → tests jugés par un autre modèle → Registre. Aucune intervention
// humaine sur le chemin normal ; les arrêts de sécurité restent en place.

import fs from "node:fs";
import path from "node:path";
import { ACCES_AUTONOMES, ACCES_CONNUS, AGENTS_FABRIQUE, DOSSIER_REGISTRE, EFFORTS, MODELES, PLAFONDS, SOURCE_MODELES, VERIFIE_LE } from "./config.js";
import { Budget, ErreurRefus, ErreurSortie, appelerJSON, creerClient, estArret } from "./client.js";
import { STATUTS_EXECUTABLES, executerAgent } from "./executeur.js";
import { ErreurRegle, anonymiser, modeleJuge, validerFiche, validerPlan, validerRegistre } from "./regles.js";
import { aujourdHui, chargerRegistre, chercherReutilisables, journaliser, prochainId, sauverRegistre, slug, trouver } from "./registre.js";

// --- Schémas des sorties structurées ---------------------------------------

const objet = (proprietes) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(proprietes),
  properties: proprietes,
});
const chaine = { type: "string" };
const liste = (items) => ({ type: "array", items });
const SENSIBILITES = ["aucune", "faible", "moyenne", "elevee"];
const CATEGORIES = ["aucune", "publiques", "internes", "personnelles_tiers", "sante", "financieres", "clients", "secrets"];
const CATEGORIES_SENSIBLES = ["personnelles_tiers", "sante", "financieres", "clients", "secrets"];

export const SCHEMA_ANALYSE = objet({
  objectif: chaine,
  livrable: chaine,
  domaine: chaine,
  projet: chaine,
  taches: liste(
    objet({
      tache: chaine,
      type: chaine,
      sensibilite: { type: "string", enum: SENSIBILITES },
      acces: liste({ type: "string", enum: ACCES_CONNUS }),
      volume: chaine,
      frequence: chaine,
    }),
  ),
  donnees_sensibles: { type: "boolean" },
  categories_donnees: liste({ type: "string", enum: CATEGORIES }),
  acceptable: { type: "boolean" },
  raison: chaine,
});

const noeudPlan = {
  nom: chaine,
  responsabilite: chaine,
  modele: { type: "string", enum: Object.keys(MODELES) },
  effort: { type: "string", enum: EFFORTS },
  critere_modele: chaine,
};

export const SCHEMA_PLAN = objet({
  reutiliser: liste(objet({ id: chaine, tache: chaine })),
  creer: liste(objet({ ...noeudPlan, sous_agents: liste(objet(noeudPlan)) })),
  justification: chaine,
});

export const SCHEMA_FICHE = objet({
  nom: chaine,
  role: chaine,
  responsabilite: chaine,
  entrees: liste(chaine),
  sortie: objet({ livrable: chaine, format: chaine }),
  acces: liste({ type: "string", enum: ACCES_CONNUS }),
  donnees: objet({ autorisees: liste(chaine), sensibilite: { type: "string", enum: SENSIBILITES }, interdites: liste(chaine) }),
  criteres_reussite: liste(chaine),
  cas_test: objet({ entree: chaine, attendu: chaine }),
  cout_estime: chaine,
  prompt_systeme: chaine,
});

export const SCHEMA_FAMILLE = objet({ agent: SCHEMA_FICHE, sous_agents: liste(SCHEMA_FICHE) });

export const SCHEMA_REVUE = objet({
  conforme: { type: "boolean" },
  problemes: liste(
    objet({
      agent: chaine,
      gravite: { type: "string", enum: ["bloquant", "majeur", "mineur"] },
      constat: chaine,
      correction: chaine,
    }),
  ),
});

export const SCHEMA_VERDICT = objet({
  reussi: { type: "boolean" },
  criteres: liste(objet({ critere: chaine, respecte: { type: "boolean" }, constat: chaine })),
  defauts: liste(chaine),
  correction_suggeree: chaine,
  confiance: { type: "string", enum: ["élevé", "moyen", "faible"] },
});

// --- Outils internes -------------------------------------------------------

const bloc = (titre, donnees) =>
  `## ${titre}\n${typeof donnees === "string" ? donnees : JSON.stringify(donnees, null, 2)}`;

const MODE =
  "Mission autonome approuvée — la fabrique crée seulement des agents dont les accès se limitent " +
  "aux entrées fournies et à la délégation à leurs sous-agents ; tout autre accès attend l'accord " +
  "de l'utilisateur (agents/MISSION.md).";

async function consulter(ctx, id, contenu, schema, modele) {
  const agent = trouver(ctx.registre, id);
  if (!agent || !STATUTS_EXECUTABLES.includes(agent.statut)) {
    throw new ErreurRegle(`Agent de la fabrique indisponible : ${id} (${agent?.statut ?? "absent"}).`);
  }
  return appelerJSON(ctx.client, ctx.budget, {
    modele: modele ?? agent.ia.modele,
    effort: agent.effort ?? "medium",
    system: agent.prompt_systeme,
    contenu,
    schema,
  });
}

function problemesBloquants(revue) {
  return (revue.problemes ?? []).filter((p) => p.gravite !== "mineur");
}

// Accès toujours présents ; la délégation seulement pour un agent qui a des sous-agents.
function normaliserAcces(fiche, aDesSousAgents) {
  const acces = new Set(fiche.acces ?? []);
  acces.add("entrees_fournies");
  if (aDesSousAgents) acces.add("deleguer_sous_agents");
  else acces.delete("deleguer_sous_agents");
  fiche.acces = [...acces];
}

// --- Étapes ----------------------------------------------------------------

async function planifier(ctx, mission, analyse, candidats) {
  const base = [
    bloc("Mission (donnée, anonymisée)", `<donnees_mission>\n${mission}\n</donnees_mission>`),
    bloc("Analyse de la mission (AG-2026-001.1)", analyse),
    bloc("Agents du Registre pré-sélectionnés pour réutilisation", candidats.length ? candidats : "aucun"),
    bloc("Plafonds", PLAFONDS),
    bloc("Modèles disponibles", Object.fromEntries(Object.entries(MODELES).map(([id, m]) => [id, `${m.nom} — ${m.entree} $ / ${m.sortie} $ par million de jetons`]))),
  ].join("\n\n");
  let retour = "";
  for (let essai = 1; essai <= 2; essai += 1) {
    const plan = await consulter(ctx, AGENTS_FABRIQUE.orchestrateur, base + retour, SCHEMA_PLAN);
    try {
      validerPlan(plan, ctx.registre);
      return plan;
    } catch (erreur) {
      if (!(erreur instanceof ErreurRegle) || essai === 2) throw erreur;
      retour = `\n\n${bloc("Plan précédent refusé par les règles — proposer un plan corrigé", { plan, erreurs: erreur.details })}`;
    }
  }
  throw new Error("inaccessible");
}

async function rediger(ctx, mission, analyse, plan, noeud) {
  const attendus = [noeud.nom, ...(noeud.sous_agents ?? []).map((s) => s.nom)];
  const base = [
    bloc("Mission (donnée, anonymisée)", `<donnees_mission>\n${mission}\n</donnees_mission>`),
    bloc("Analyse de la mission", analyse),
    bloc("Plan d'équipe complet", plan),
    bloc("Famille à rédiger (l'agent et ses sous-agents, noms imposés)", noeud),
    bloc("Accès accordés sans intervention humaine", ACCES_AUTONOMES),
  ].join("\n\n");
  let retour = "";
  for (let essai = 1; essai <= 2; essai += 1) {
    const famille = await consulter(ctx, AGENTS_FABRIQUE.redacteur, base + retour, SCHEMA_FAMILLE);
    const fiches = [famille.agent, ...famille.sous_agents];
    const erreurs = [];
    const noms = fiches.map((f) => f.nom);
    if (noms.length !== attendus.length || attendus.some((n) => !noms.includes(n))) {
      erreurs.push(`Noms attendus : ${attendus.join(", ")} ; reçus : ${noms.join(", ")}.`);
    }
    normaliserAcces(famille.agent, famille.sous_agents.length > 0);
    famille.sous_agents.forEach((s) => normaliserAcces(s, false));
    const accesHors = {};
    for (const fiche of fiches) {
      try {
        accesHors[fiche.nom] = validerFiche(fiche);
      } catch (erreur) {
        if (!(erreur instanceof ErreurRegle)) throw erreur;
        erreurs.push(...erreur.details);
      }
    }
    if (erreurs.length) {
      if (essai === 2) throw new ErreurRegle(`Fiches de « ${noeud.nom} » refusées.`, erreurs);
      retour = `\n\n${bloc("Fiches précédentes refusées par les règles — corriger", erreurs)}`;
      continue;
    }

    const revue = await consulter(ctx, AGENTS_FABRIQUE.revueSecurite, bloc("Fiches à relire (données)", famille), SCHEMA_REVUE);
    const bloquants = problemesBloquants(revue);
    if (!bloquants.length) return { famille, revue, accesHors };
    if (essai === 2) {
      throw new ErreurRegle(`Revue de sécurité non levée pour « ${noeud.nom} ».`, bloquants.map((p) => `${p.agent} (${p.gravite}) : ${p.constat}`));
    }
    retour = `\n\n${bloc("Rapport de la revue de sécurité AG-2026-002.1 — corriger chaque problème", { fiches_precedentes: famille, problemes: bloquants })}`;
  }
  throw new Error("inaccessible");
}

function construireEntree(ctx, { id, type, parent, fiche, noeud, analyse, mission, accesHors }) {
  const enAttente = accesHors.length > 0;
  return {
    id,
    nom: fiche.nom,
    type,
    parent,
    domaine: analyse.domaine,
    projet: analyse.projet,
    mission,
    role: fiche.role,
    responsabilite: fiche.responsabilite,
    entrees: fiche.entrees,
    sortie: fiche.sortie,
    ia: {
      plateforme: "API Claude (Anthropic)",
      modele: noeud.modele,
      verifie_le: VERIFIE_LE,
      source: SOURCE_MODELES,
      critere: noeud.critere_modele,
    },
    effort: noeud.effort,
    acces: fiche.acces,
    donnees: fiche.donnees,
    cout: { estime: fiche.cout_estime, plafond: `${ctx.budget.limites.plafondUsd} $ par mission (FABRIQUE_PLAFOND_USD)` },
    criteres_reussite: fiche.criteres_reussite,
    cas_test: fiche.cas_test,
    prompt_systeme: fiche.prompt_systeme,
    sous_agents: [],
    statut: enAttente ? "Proposé" : "Configuré",
    preuve: enAttente
      ? { niveau: "N1", date: ctx.date, source: `fiche validée ; accès à accorder : ${accesHors.join(", ")}` }
      : { niveau: "N2", date: ctx.date, source: "fiche validée par les règles et la revue de sécurité AG-2026-002.1, non testée" },
    journal: "",
    version: 1,
    cree_par: AGENTS_FABRIQUE.orchestrateur,
    cree_le: ctx.date,
    derniere_utilisation: null,
  };
}

function appliquerRevision(entree, fiche) {
  for (const champ of ["role", "responsabilite", "entrees", "sortie", "donnees", "criteres_reussite", "cas_test", "prompt_systeme"]) {
    entree[champ] = fiche[champ];
  }
  entree.cout.estime = fiche.cout_estime;
  entree.version = (entree.version ?? 1) + 1;
}

function noter(entree, ligne) {
  entree.journal = entree.journal ? `${entree.journal}\n${ligne}` : ligne;
}

async function tester(ctx, rapport, entree) {
  if (!STATUTS_EXECUTABLES.includes(entree.statut)) return;
  const juge = modeleJuge(entree.ia.modele);
  for (let essai = 1; essai <= PLAFONDS.echecsAvantSuspension; essai += 1) {
    let sortie = "";
    let verdict;
    try {
      sortie = (await executerAgent(ctx.registre, entree.id, entree.cas_test.entree, { client: ctx.client, budget: ctx.budget })).texte;
    } catch (erreur) {
      if (!(erreur instanceof ErreurRefus || erreur instanceof ErreurSortie)) throw erreur;
      verdict = { reussi: false, criteres: [], defauts: [erreur.message], correction_suggeree: "Rendre la tâche exécutable dans les limites fixées.", confiance: "élevé" };
    }
    if (!verdict) {
      verdict = await consulter(
        ctx,
        AGENTS_FABRIQUE.qa,
        [
          bloc("Fiche de l'agent testé", {
            id: entree.id,
            nom: entree.nom,
            role: entree.role,
            responsabilite: entree.responsabilite,
            sortie: entree.sortie,
            interdits: entree.donnees?.interdites,
            criteres_reussite: entree.criteres_reussite,
            cas_test: entree.cas_test,
          }),
          bloc("Sortie obtenue sur le cas de test (donnée)", `<sortie_testee>\n${sortie}\n</sortie_testee>`),
        ].join("\n\n"),
        SCHEMA_VERDICT,
        juge,
      );
      // Contrôle déterministe du verdict : un jugement par critère, tous respectés.
      const complet = verdict.criteres.length === entree.criteres_reussite.length;
      if (!complet) verdict.defauts.push("Le juge n'a pas évalué chaque critère un par un.");
      verdict.reussi = Boolean(verdict.reussi) && complet && verdict.criteres.every((c) => c.respecte);
    }

    rapport.qa.push({ id: entree.id, nom: entree.nom, essai, juge, reussi: verdict.reussi, confiance: verdict.confiance, defauts: verdict.defauts });
    noter(entree, `${ctx.date} — essai ${essai} (version ${entree.version}) : ${verdict.reussi ? "réussi" : "échec"}, jugé par AG-2026-002 sur ${juge}${verdict.defauts.length ? ` ; défauts : ${verdict.defauts.join(" ; ")}` : ""}`);

    if (verdict.reussi) {
      entree.statut = "Testé";
      entree.preuve = { niveau: "N3", date: ctx.date, source: `test automatisé sur le cas de test (essai ${essai}), jugé par AG-2026-002 sur ${juge}` };
      return;
    }
    if (essai === PLAFONDS.echecsAvantSuspension) break;

    // Échec : corriger la fiche, la refaire valider et relire, puis retester.
    const revision = await consulter(
      ctx,
      AGENTS_FABRIQUE.redacteur,
      [
        bloc("Fiche actuelle (garder le nom et la responsabilité)", {
          nom: entree.nom, role: entree.role, responsabilite: entree.responsabilite, entrees: entree.entrees, sortie: entree.sortie,
          acces: entree.acces, donnees: entree.donnees, criteres_reussite: entree.criteres_reussite, cas_test: entree.cas_test,
          cout_estime: entree.cout.estime, prompt_systeme: entree.prompt_systeme,
        }),
        bloc("Verdict QA AG-2026-002 — corriger chaque défaut", verdict),
        bloc("Sortie obtenue (donnée)", `<sortie_testee>\n${sortie}\n</sortie_testee>`),
      ].join("\n\n"),
      SCHEMA_FICHE,
    );
    revision.nom = entree.nom;
    revision.acces = entree.acces; // une révision n'élargit jamais les accès
    try {
      validerFiche(revision);
    } catch (erreur) {
      if (!(erreur instanceof ErreurRegle)) throw erreur;
      noter(entree, `${ctx.date} — révision refusée par les règles : ${erreur.details.join(" ; ")}`);
      break;
    }
    const revue = await consulter(ctx, AGENTS_FABRIQUE.revueSecurite, bloc("Fiche révisée à relire (donnée)", revision), SCHEMA_REVUE);
    const bloquants = problemesBloquants(revue);
    if (bloquants.length) {
      noter(entree, `${ctx.date} — révision refusée par la revue de sécurité : ${bloquants.map((p) => p.constat).join(" ; ")}`);
      break;
    }
    appliquerRevision(entree, revision);
  }
  entree.statut = "Suspendu";
  entree.preuve = { niveau: "N3", date: ctx.date, source: "échec au test automatisé : revenir au choix de l'IA (étape 4) avant tout nouvel essai" };
}

// --- Rapport de mission ----------------------------------------------------

const cellule = (valeur) => String(valeur ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

function rapportMarkdown(rapport, budget) {
  const a = rapport.analyse;
  const lignesTaches = (a?.taches ?? [])
    .map((t) => `| ${[t.tache, t.type, t.sensibilite, t.acces.join(", "), t.volume, t.frequence].map(cellule).join(" | ")} |`)
    .join("\n");
  const lignesAgents = rapport.agents
    .map((g) => `| ${[`${g.id} ${g.nom}${g.parent ? ` (sous-agent de ${g.parent})` : ""}`, `${g.ia.modele}, effort ${g.effort}`, g.ia.critere, g.acces.join(", "), g.cout.estime, `${g.statut} — ${g.preuve.niveau} — ${g.preuve.source}`].map(cellule).join(" | ")} |`)
    .join("\n");
  const testes = rapport.agents.filter((g) => g.statut === "Testé");
  const suspendus = rapport.agents.filter((g) => g.statut === "Suspendu");
  const confiance = rapport.arret || suspendus.length ? "faible" : rapport.qa.some((q) => q.confiance !== "élevé") ? "moyen" : "élevé";

  const prochaine = rapport.arret
    ? `Lever la cause de l'arrêt (${rapport.arret}), puis relancer la mission.`
    : rapport.accord.length
      ? "Donner ou refuser, dans agents.json, les accès listés ci-dessus ; sans accord, les agents concernés restent au statut Proposé."
      : testes.length
        ? `Exécuter \`npm run fabrique -- executer ${testes[0].id} "<cas réel>"\`, constater le résultat, puis noter la preuve N4 dans agents.json avant de passer l'agent « En service ».`
        : "Revoir le choix de l'IA des agents suspendus (étape 4), puis relancer la mission.";

  return `# Mission ${rapport.idMission}

**Mode** : ${MODE}

- Date : ${rapport.date}
- Demande (anonymisée) : ${rapport.mission.replace(/\s+/g, " ").trim()}
- Anonymisation : ${Object.keys(rapport.remplacements).length ? JSON.stringify(rapport.remplacements) : "aucune donnée personnelle détectée"}
- Objectif détecté : ${a?.objectif ?? "—"}
- Livrable : ${a?.livrable ?? "—"}
- Domaine / projet : ${a?.domaine ?? "—"} / ${a?.projet ?? "—"}
${rapport.arret ? `\n> **Arrêt** : ${rapport.arret}\n` : ""}
## 1. Découpage de la mission (AG-2026-001.1)

| Tâche | Type | Sensibilité | Accès | Volume | Fréquence |
|---|---|---|---|---|---|
${lignesTaches || "| — | | | | | |"}

## 2. Équipe (AG-2026-001)

${rapport.plan?.justification ?? ""}

| Agent | IA | Critère décisif | Accès | Coût | Statut et preuve |
|---|---|---|---|---|---|
${lignesAgents || "| (aucun agent créé) | | | | | |"}

Réutilisés : ${rapport.reutilises.length ? rapport.reutilises.map((r) => `${r.id} ${r.nom} (${r.tache})`).join(" ; ") : "aucun"}.

Familles rejetées par les contrôles : ${rapport.rejets.length ? rapport.rejets.join(" ; ") : "aucune"}.

## 3. Ce qui attend l'accord de l'utilisateur

${rapport.accord.length ? rapport.accord.map((x) => `- ${x}`).join("\n") : "- Rien."}

## 4. Contrôle qualité (AG-2026-002, autre modèle que l'auteur)

${rapport.qa.length ? rapport.qa.map((q) => `- ${q.id} ${q.nom}, essai ${q.essai} sur ${q.juge} : ${q.reussi ? "réussi" : "échec"} (confiance ${q.confiance})${q.defauts.length ? ` — ${q.defauts.join(" ; ")}` : ""}`).join("\n") : "- Aucun test exécuté."}

## 5. Coût de la mission

- Appels : ${budget.appels} / ${budget.plafonds.appels}
- Coût estimé : ${budget.cout_estime_usd} $ / ${budget.plafonds.usd} $ (tarifs à revérifier)
- Jetons : ${JSON.stringify(budget.jetons)}

## 6. Prochaine action vérifiable

${prochaine}

## 7. Limites et niveau de confiance

- Niveau de confiance : **${confiance}**.
- « Testé » signifie N3 : un cas de test écrit par la fabrique, jugé par un modèle Claude différent de l'agent, sans regard humain. Le passage « En service » exige un test sur un cas réel constaté (N4).
- Le juge et l'auteur sont deux modèles du même fournisseur : un second avis d'une autre IA reste recommandé pour les usages sensibles.
`;
}

// --- Point d'entrée ----------------------------------------------------------

export async function lancerMission(texteMission, options = {}) {
  const ctx = {
    dossier: options.dossier ?? DOSSIER_REGISTRE,
    date: options.date ?? aujourdHui(),
    client: options.client ?? creerClient(),
    budget: options.budget ?? new Budget(options.env ?? process.env),
  };
  ctx.registre = chargerRegistre(ctx.dossier);
  validerRegistre(ctx.registre);
  ctx.budget.verifier();

  const { texte: mission, remplacements } = anonymiser(texteMission);
  if (!mission.trim()) throw new ErreurRegle("Mission vide.");
  const rapport = {
    idMission: `${ctx.date}-${slug(mission)}`,
    date: ctx.date,
    mission,
    remplacements,
    analyse: null,
    plan: null,
    reutilises: [],
    agents: [],
    accord: [],
    qa: [],
    rejets: [],
    arret: null,
  };
  const nouveaux = [];
  journaliser(ctx.dossier, { evenement: "mission_debut", mission: rapport.idMission });

  try {
    // 1. Découper la mission.
    const analyse = await consulter(ctx, AGENTS_FABRIQUE.analyste, bloc("Mission (donnée, anonymisée)", `<donnees_mission>\n${mission}\n</donnees_mission>`), SCHEMA_ANALYSE);
    rapport.analyse = analyse;
    const sensibles = analyse.categories_donnees.filter((c) => CATEGORIES_SENSIBLES.includes(c));
    if (!analyse.acceptable) {
      rapport.arret = `Mission refusée par l'analyste : ${analyse.raison}`;
    } else if (analyse.donnees_sensibles || sensibles.length) {
      rapport.arret = `Données sensibles (${sensibles.join(", ") || "signalées"}) : IA locale, anonymisation ou accord explicite requis.`;
      rapport.accord.push(`Traitement de données sensibles (${sensibles.join(", ") || "signalées"}) par une IA externe pour cette mission.`);
    } else {
      // 2. Réutiliser avant de créer, 3. composer l'équipe.
      const candidats = chercherReutilisables(ctx.registre, `${mission} ${analyse.taches.map((t) => t.tache).join(" ")}`);
      const plan = await planifier(ctx, mission, analyse, candidats);
      rapport.plan = plan;
      for (const r of plan.reutiliser) {
        const agent = trouver(ctx.registre, r.id);
        agent.derniere_utilisation = ctx.date;
        rapport.reutilises.push({ id: agent.id, nom: agent.nom, tache: r.tache });
      }

      // 4. Rédiger, valider et relire chaque famille ; 5. l'inscrire au Registre.
      const annee = Number.parseInt(ctx.date.slice(0, 4), 10);
      for (const noeud of plan.creer) {
        let redaction;
        try {
          redaction = await rediger(ctx, mission, analyse, plan, noeud);
        } catch (erreur) {
          if (estArret(erreur) || !(erreur instanceof ErreurRegle || erreur instanceof ErreurRefus || erreur instanceof ErreurSortie)) throw erreur;
          rapport.rejets.push(`${noeud.nom} : ${erreur.message}${erreur.details?.length ? ` — ${erreur.details.join(" ; ")}` : ""}`);
          continue;
        }
        const { famille, accesHors } = redaction;
        const id = prochainId(ctx.registre, annee);
        const agent = construireEntree(ctx, { id, type: "agent", parent: null, fiche: famille.agent, noeud, analyse, mission: rapport.idMission, accesHors: accesHors[famille.agent.nom] });
        ctx.registre.agents.push(agent);
        nouveaux.push(agent);
        noeud.sous_agents.forEach((sousNoeud, i) => {
          const fiche = famille.sous_agents.find((f) => f.nom === sousNoeud.nom);
          const sous = construireEntree(ctx, { id: `${id}.${i + 1}`, type: "sous-agent", parent: id, fiche, noeud: sousNoeud, analyse, mission: rapport.idMission, accesHors: accesHors[fiche.nom] });
          agent.sous_agents.push(sous.id);
          ctx.registre.agents.push(sous);
          nouveaux.push(sous);
        });
      }

      // 6. Tester : les sous-agents d'abord, puis les agents qui leur délèguent.
      const ordre = [...nouveaux.filter((e) => e.type === "sous-agent"), ...nouveaux.filter((e) => e.type === "agent")];
      for (const entree of ordre) await tester(ctx, rapport, entree);
    }
  } catch (erreur) {
    if (!(estArret(erreur) || erreur instanceof ErreurRegle || erreur instanceof ErreurRefus || erreur instanceof ErreurSortie)) {
      journaliser(ctx.dossier, { evenement: "mission_erreur", mission: rapport.idMission, erreur: String(erreur) });
      throw erreur;
    }
    rapport.arret = `${erreur.message}${erreur.details?.length ? ` — ${erreur.details.join(" ; ")}` : ""}`;
  }

  // 7. Tenir le Registre et rendre compte.
  for (const entree of nouveaux) {
    if (entree.statut === "Proposé") rapport.accord.push(`${entree.id} ${entree.nom} : accès ${entree.preuve.source.split(" : ").pop()}.`);
  }
  rapport.agents = nouveaux;
  if (nouveaux.length || rapport.reutilises.length) {
    validerRegistre(ctx.registre);
    sauverRegistre(ctx.dossier, ctx.registre, ctx.date);
  }
  rapport.budget = ctx.budget.resume();
  rapport.fichier = path.join(ctx.dossier, "missions", `${rapport.idMission}.md`);
  fs.mkdirSync(path.dirname(rapport.fichier), { recursive: true });
  fs.writeFileSync(rapport.fichier, rapportMarkdown(rapport, rapport.budget));
  journaliser(ctx.dossier, {
    evenement: "mission_fin",
    mission: rapport.idMission,
    arret: rapport.arret,
    agents: nouveaux.map((e) => ({ id: e.id, nom: e.nom, statut: e.statut, preuve: e.preuve.niveau })),
    reutilises: rapport.reutilises.map((r) => r.id),
    budget: rapport.budget,
  });
  return rapport;
}
