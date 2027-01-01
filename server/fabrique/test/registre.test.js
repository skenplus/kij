import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ENTETE_CSV, chargerRegistre, chercherReutilisables, exporter, prochainId, slug, trouver, versCSV, versClaudeCode } from "../registre.js";
import { registreTemporaire } from "./aides.js";

test("prochainId suit le plus grand numéro de l'année", () => {
  const registre = chargerRegistre(registreTemporaire());
  assert.equal(prochainId(registre, 2026), "AG-2026-003");
  assert.equal(prochainId(registre, 2027), "AG-2027-001");
});

test("versCSV produit l'en-tête du Registre et une ligne par agent", () => {
  const registre = chargerRegistre(registreTemporaire());
  registre.agents[0].role = 'Rôle; avec "guillemets"';
  const lignes = versCSV(registre).trim().split("\n");
  assert.equal(lignes[0], ENTETE_CSV);
  assert.equal(lignes.length, registre.agents.length + 1);
  assert.ok(lignes[1].includes('"Rôle; avec ""guillemets"""'));
});

test("versClaudeCode : en-tête YAML, modèle traduit, sous-agent sans outil Agent", () => {
  const registre = chargerRegistre(registreTemporaire());
  const sous = versClaudeCode(trouver(registre, "AG-2026-002.1"), registre);
  assert.match(sous, /^---\nname: revue-securite-prompts\n/);
  assert.match(sous, /\ntools: Read, Grep, Glob\ndisallowedTools: Agent\nmodel: sonnet\neffort: high\n---\n/);
  const parent = versClaudeCode(trouver(registre, "AG-2026-001"), registre);
  assert.ok(!parent.includes("disallowedTools"));
  assert.match(parent, /model: opus/);
  assert.match(parent, /analyste-mission .*redacteur-fiches/s);
});

test("exporter écrit le CSV, une fiche et une configuration par agent", () => {
  const dossier = registreTemporaire();
  const registre = chargerRegistre(dossier);
  exporter(dossier, registre);
  assert.equal(fs.readdirSync(path.join(dossier, "fiches")).length, registre.agents.length);
  assert.equal(fs.readdirSync(path.join(dossier, "exports", "claude-code")).length, registre.agents.length);
  assert.ok(fs.readFileSync(path.join(dossier, "registre.csv"), "utf8").startsWith(ENTETE_CSV));
});

test("chercherReutilisables trouve l'agent QA pour une tâche de contrôle", () => {
  const registre = chargerRegistre(registreTemporaire());
  const candidats = chercherReutilisables(registre, "juger la sortie d'un agent selon ses critères de réussite");
  assert.equal(candidats[0].id, "AG-2026-002");
  assert.ok(candidats.every((c) => !c.id.includes(".")), "aucun sous-agent proposé seul");
});

test("slug", () => {
  assert.equal(slug("Résumé hebdo des retours — site KIJ !"), "resume-hebdo-des-retours-site-kij");
  assert.equal(slug("!!!"), "mission");
});
