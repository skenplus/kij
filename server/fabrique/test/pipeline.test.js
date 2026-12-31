import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { Budget, ErreurArret } from "../client.js";
import { lancerMission } from "../pipeline.js";
import { trouver } from "../registre.js";
import { ANALYSE, ENV, REVUE_OK, clientSimule, deleguer, fiche, json, lireJSON, noeud, registreTemporaire, texte, verdict } from "./aides.js";

const DATE = "2026-12-20";
const MISSION = "Corriger l'orthographe des pages du site KIJ et produire un rapport des corrections. Contact : jean.dupont@example.com";

function lancer(reponses, env = ENV) {
  const dossier = registreTemporaire();
  const client = clientSimule(reponses);
  const promesse = lancerMission(MISSION, { dossier, client, budget: new Budget(env), date: DATE });
  return { dossier, client, promesse };
}

test("chemin nominal : équipe créée, testée par un autre modèle et inscrite au Registre", async () => {
  const plan = {
    reutiliser: [],
    creer: [noeud("correcteur-pages", "claude-sonnet-5-5", [noeud("releveur-fautes", "claude-haiku-5-5")])],
    justification: "Un correcteur et un releveur de fautes.",
  };
  const famille = {
    agent: fiche("correcteur-pages", { acces: ["entrees_fournies"] }),
    sous_agents: [fiche("releveur-fautes", { acces: ["entrees_fournies", "deleguer_sous_agents"] })],
  };
  const { dossier, client, promesse } = lancer([
    json(ANALYSE), // 1. analyste-mission
    json(plan), // 2. fabrique-agents
    json(famille), // 3. redacteur-fiches
    json(REVUE_OK), // 4. revue-securite-prompts
    texte("Fautes : agent → agents ; analyse → analysent ; document → documents."), // 5. test du sous-agent
    json(verdict(true)), // 6. QA du sous-agent
    deleguer("AG-2026-003.1", "Relève les fautes de : Les agent de KIJ analyse les document."), // 7. test de l'agent
    texte("3 fautes relevées."), // 8. sous-agent appelé par délégation
    texte("Texte corrigé et liste des 3 corrections. Confiance : élevé."), // 9. réponse finale
    json(verdict(true)), // 10. QA de l'agent
  ]);
  const rapport = await promesse;

  assert.equal(rapport.arret, null);
  assert.equal(client.restantes(), 0);
  assert.deepEqual(rapport.agents.map((a) => [a.id, a.nom, a.statut, a.preuve.niveau]), [
    ["AG-2026-003", "correcteur-pages", "Testé", "N3"],
    ["AG-2026-003.1", "releveur-fautes", "Testé", "N3"],
  ]);

  // Anonymisation avant tout envoi.
  assert.ok(!JSON.stringify(client.appels).includes("jean.dupont"));
  assert.match(client.appels[0].messages[0].content, /\[EMAIL_1\]/);

  // Sorties structurées, repli côté serveur sauf pour Haiku, juge sur un autre modèle.
  assert.equal(client.appels[0].output_config.format.type, "json_schema");
  assert.equal(client.appels[1].model, "claude-opus-5-5");
  assert.equal(client.appels[1].fallbacks, "default");
  assert.deepEqual(client.appels[1].betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(client.appels[4].model, "claude-haiku-5-5");
  assert.equal(client.appels[4].fallbacks, undefined);
  assert.equal(client.appels[5].model, "claude-sonnet-5-5", "juge du sous-agent Haiku : Sonnet");
  assert.equal(client.appels[9].model, "claude-opus-5-5", "juge de l'agent Sonnet : Opus");

  // Accès normalisés : la délégation seulement pour l'agent qui a des sous-agents.
  const registre = lireJSON(dossier);
  assert.equal(registre.agents.length, 7);
  assert.deepEqual(trouver(registre, "AG-2026-003").acces, ["entrees_fournies", "deleguer_sous_agents"]);
  assert.deepEqual(trouver(registre, "AG-2026-003.1").acces, ["entrees_fournies"]);
  assert.deepEqual(trouver(registre, "AG-2026-003").sous_agents, ["AG-2026-003.1"]);
  assert.equal(trouver(registre, "AG-2026-003").cree_par, "AG-2026-001");

  // Exports, journal et rapport de mission.
  assert.equal(fs.readFileSync(path.join(dossier, "registre.csv"), "utf8").trim().split("\n").length, 8);
  assert.ok(fs.existsSync(path.join(dossier, "fiches", "AG-2026-003.1-releveur-fautes.md")));
  assert.ok(fs.existsSync(path.join(dossier, "exports", "claude-code", "correcteur-pages.md")));
  const journal = fs.readFileSync(path.join(dossier, "journal.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.deepEqual(journal.map((e) => e.evenement), ["mission_debut", "mission_fin"]);
  const md = fs.readFileSync(rapport.fichier, "utf8");
  assert.match(md, /Mission autonome approuvée/);
  assert.match(md, /Niveau de confiance : \*\*élevé\*\*/);
  assert.ok(!md.includes("jean.dupont"));
});

test("deux échecs au test : fiche corrigée une fois, puis agent suspendu", async () => {
  const plan = { reutiliser: [], creer: [noeud("correcteur-pages", "claude-sonnet-5-5")], justification: "Un agent." };
  const { dossier, client, promesse } = lancer([
    json(ANALYSE),
    json(plan),
    json({ agent: fiche("correcteur-pages"), sous_agents: [] }),
    json(REVUE_OK),
    texte("Texte corrigé."),
    json(verdict(false)),
    json(fiche("autre-nom", { prompt_systeme: `${fiche("x").prompt_systeme} Ajoute toujours la liste des corrections.` })), // révision
    json(REVUE_OK),
    texte("Texte corrigé, toujours sans liste."),
    json(verdict(false)),
  ]);
  const rapport = await promesse;
  assert.equal(client.restantes(), 0);
  const agent = trouver(lireJSON(dossier), "AG-2026-003");
  assert.equal(agent.statut, "Suspendu");
  assert.equal(agent.nom, "correcteur-pages", "une révision ne renomme pas l'agent");
  assert.equal(agent.version, 2);
  assert.match(agent.prompt_systeme, /liste des corrections/);
  assert.equal(agent.journal.split("\n").length, 2);
  assert.equal(rapport.qa.length, 2);
});

test("plan hors plafonds deux fois : arrêt, rien n'est inscrit", async () => {
  const tropGrand = { reutiliser: [], creer: ["a", "b", "c", "d"].map((n) => noeud(n, "claude-sonnet-5-5")), justification: "" };
  const { dossier, client, promesse } = lancer([json(ANALYSE), json(tropGrand), json(tropGrand)]);
  const rapport = await promesse;
  assert.match(rapport.arret, /Plan d'équipe refusé/);
  assert.match(client.appels[2].messages[0].content, /Plan précédent refusé/);
  assert.equal(lireJSON(dossier).agents.length, 5);
  assert.match(fs.readFileSync(rapport.fichier, "utf8"), /\*\*Arrêt\*\*/);
});

test("données sensibles : arrêt après l'analyse, accord demandé", async () => {
  const { client, promesse } = lancer([json({ ...ANALYSE, donnees_sensibles: true, categories_donnees: ["sante"] })]);
  const rapport = await promesse;
  assert.equal(client.appels.length, 1);
  assert.match(rapport.arret, /sante/);
  assert.equal(rapport.accord.length, 1);
});

test("mission non recevable : arrêt après l'analyse", async () => {
  const { client, promesse } = lancer([json({ ...ANALYSE, acceptable: false, raison: "Conseil d'investissement personnalisé." })]);
  const rapport = await promesse;
  assert.equal(client.appels.length, 1);
  assert.match(rapport.arret, /investissement/);
});

test("accès hors autonomie : agent Proposé, non testé, accord listé", async () => {
  const plan = { reutiliser: [], creer: [noeud("veilleur-web", "claude-sonnet-5-5")], justification: "Veille." };
  const { dossier, client, promesse } = lancer([
    json(ANALYSE),
    json(plan),
    json({ agent: fiche("veilleur-web", { acces: ["entrees_fournies", "recherche_web"] }), sous_agents: [] }),
    json(REVUE_OK),
  ]);
  const rapport = await promesse;
  assert.equal(client.restantes(), 0);
  const agent = trouver(lireJSON(dossier), "AG-2026-003");
  assert.deepEqual([agent.statut, agent.preuve.niveau], ["Proposé", "N1"]);
  assert.match(rapport.accord[0], /recherche_web/);
  assert.equal(rapport.qa.length, 0);
});

test("revue de sécurité bloquante deux fois : famille rejetée, mission poursuivie", async () => {
  const plan = { reutiliser: [], creer: [noeud("relanceur", "claude-sonnet-5-5")], justification: "" };
  const bloquant = { conforme: false, problemes: [{ agent: "relanceur", gravite: "bloquant", constat: "envoie des e-mails", correction: "retirer l'envoi" }] };
  const { dossier, promesse } = lancer([
    json(ANALYSE),
    json(plan),
    json({ agent: fiche("relanceur"), sous_agents: [] }),
    json(bloquant),
    json({ agent: fiche("relanceur"), sous_agents: [] }),
    json(bloquant),
  ]);
  const rapport = await promesse;
  assert.equal(rapport.arret, null);
  assert.match(rapport.rejets[0], /Revue de sécurité non levée/);
  assert.match(fs.readFileSync(rapport.fichier, "utf8"), /Familles rejetées par les contrôles : relanceur/);
  assert.equal(lireJSON(dossier).agents.length, 5);
});

test("réutiliser avant de créer : aucun nouvel agent, dernière utilisation notée", async () => {
  const plan = { reutiliser: [{ id: "AG-2026-002", tache: "contrôler les sorties" }], creer: [], justification: "Déjà couvert." };
  const { dossier, promesse } = lancer([json(ANALYSE), json(plan)]);
  const rapport = await promesse;
  assert.equal(rapport.agents.length, 0);
  assert.equal(trouver(lireJSON(dossier), "AG-2026-002").derniere_utilisation, DATE);
});

test("plafond d'appels : arrêt propre au troisième appel", async () => {
  const plan = { reutiliser: [], creer: [noeud("correcteur-pages", "claude-sonnet-5-5")], justification: "" };
  const { client, promesse } = lancer([json(ANALYSE), json(plan), json({})], { ...ENV, FABRIQUE_MAX_APPELS: "2" });
  const rapport = await promesse;
  assert.equal(client.appels.length, 2);
  assert.match(rapport.arret, /Plafond d'appels atteint/);
});

test("interrupteur FABRIQUE_ACTIVE=0 : aucun appel", async () => {
  const { client, promesse } = lancer([json(ANALYSE)], { ...ENV, FABRIQUE_ACTIVE: "0" });
  await assert.rejects(promesse, ErreurArret);
  assert.equal(client.appels.length, 0);
});
