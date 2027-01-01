import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { ErreurRegle, anonymiser, contientSecret, idValide, modeleJuge, validerFiche, validerPlan, validerRegistre } from "../regles.js";
import { GRAINE, REGISTRE_REEL, fiche, noeud } from "./aides.js";

const graine = () => JSON.parse(fs.readFileSync(GRAINE, "utf8"));

test("anonymiser masque e-mail, téléphone, IBAN, NIR et secret", () => {
  const { texte, remplacements } = anonymiser(
    "Écrire à jean.dupont@example.com ou au 06 12 34 56 78, IBAN FR76 3000 6000 0112 3456 7890 189, NIR 1 85 05 75 123 456 78, clé sk-ant-api03-abcdefghijklmnop.",
  );
  for (const fuite of ["jean.dupont", "06 12", "FR76", "1 85 05", "sk-ant"]) assert.ok(!texte.includes(fuite), fuite);
  assert.deepEqual(Object.keys(remplacements).sort(), ["EMAIL", "IBAN", "NIR", "SECRET", "TELEPHONE"]);
});

test("anonymiser laisse intacts les identifiants d'agents et les dates", () => {
  const entree = "Réutiliser AG-2026-001.2 le 2026-12-20 pour 3 pages.";
  assert.equal(anonymiser(entree).texte, entree);
});

test("contientSecret détecte les formats courants", () => {
  assert.ok(contientSecret("ANTHROPIC_API_KEY=sk-ant-api03-xxxxxxxxxxxxxxxx"));
  assert.ok(contientSecret("mot de passe : Azerty123!"));
  assert.ok(contientSecret("-----BEGIN RSA PRIVATE KEY-----"));
  assert.ok(!contientSecret("Nommer la variable ANTHROPIC_API_KEY, jamais sa valeur."));
});

test("identifiants et juge sur un autre modèle", () => {
  assert.ok(idValide("AG-2026-001") && idValide("AG-2026-001.2"));
  assert.ok(!idValide("AG-26-1") && !idValide("AG-2026-001.2.1"));
  assert.equal(modeleJuge("claude-sonnet-5-5"), "claude-opus-5-5");
  assert.equal(modeleJuge("claude-opus-5-5"), "claude-sonnet-5-5");
  assert.equal(modeleJuge("claude-haiku-5-5"), "claude-sonnet-5-5");
});

test("validerPlan accepte un plan dans les plafonds", () => {
  const plan = { reutiliser: [{ id: "AG-2026-002", tache: "contrôle" }], creer: [noeud("correcteur", "claude-sonnet-5-5", [noeud("releveur", "claude-haiku-5-5")])] };
  assert.equal(validerPlan(plan, graine()), true);
});

test("validerPlan refuse dépassements, modèle inconnu, noms pris et réutilisations invalides", () => {
  const registre = graine();
  const cas = [
    [{ reutiliser: [], creer: ["a", "b", "c", "d"].map((n) => noeud(n, "claude-sonnet-5-5")) }, "Plus de 3 agents"],
    [{ reutiliser: [], creer: [noeud("a", "claude-sonnet-5-5", ["b", "c", "d"].map((n) => noeud(n, "claude-haiku-5-5")))] }, "plus de 2 sous-agents"],
    [{ reutiliser: [], creer: [noeud("a", "gpt-5")] }, "hors catalogue"],
    [{ reutiliser: [], creer: [noeud("qa-agents", "claude-sonnet-5-5")] }, "déjà pris"],
    [{ reutiliser: [], creer: [noeud("Pas_Kebab", "claude-sonnet-5-5")] }, "invalide"],
    [{ reutiliser: [{ id: "AG-2026-999", tache: "x" }], creer: [] }, "introuvable"],
    [{ reutiliser: [{ id: "AG-2026-001.1", tache: "x" }], creer: [] }, "sous-agent"],
    [{ reutiliser: [], creer: [noeud("a", "claude-sonnet-5-5", [{ ...noeud("b", "claude-haiku-5-5"), sous_agents: [noeud("c", "claude-haiku-5-5")] }])] }, "ne crée pas"],
  ];
  for (const [plan, attendu] of cas) {
    assert.throws(() => validerPlan(plan, registre), (e) => e instanceof ErreurRegle && e.details.some((d) => d.includes(attendu)), attendu);
  }
});

test("validerFiche renvoie les accès qui exigent un accord", () => {
  assert.deepEqual(validerFiche(fiche("a")), []);
  assert.deepEqual(validerFiche(fiche("a", { acces: ["entrees_fournies", "recherche_web"] })), ["recherche_web"]);
});

test("validerFiche refuse secret, sensibilité élevée, prompt trop court et accès inconnu", () => {
  const cas = [
    [fiche("a", { prompt_systeme: `${fiche("a").prompt_systeme} Clé : sk-ant-api03-abcdefghijklmnop` }), "secret"],
    [fiche("a", { donnees: { autorisees: [], sensibilite: "elevee", interdites: [] } }), "sensibilité élevée"],
    [fiche("a", { prompt_systeme: "Trop court." }), "hors bornes"],
    [fiche("a", { acces: ["root"] }), "accès inconnus"],
    [fiche("a", { criteres_reussite: [] }), "critères"],
  ];
  for (const [f, attendu] of cas) {
    assert.throws(() => validerFiche(f), (e) => e instanceof ErreurRegle && e.details.some((d) => d.includes(attendu)), attendu);
  }
});

test("validerRegistre accepte la graine et refuse les incohérences", () => {
  assert.equal(validerRegistre(graine()), true);

  const enService = graine();
  enService.agents[0].statut = "En service";
  assert.throws(() => validerRegistre(enService), /incohérent/);

  const troisNiveaux = graine();
  troisNiveaux.agents.push({ ...troisNiveaux.agents[1], id: "AG-2026-001.1.1", parent: "AG-2026-001.1", sous_agents: [] });
  assert.throws(() => validerRegistre(troisNiveaux), (e) => e.details.some((d) => d.includes("Identifiant invalide") || d.includes("deux niveaux")));
});

test("le registre réel agents/agents.json est valide et chaque fiche passe les garde-fous", () => {
  const registre = JSON.parse(fs.readFileSync(REGISTRE_REEL, "utf8"));
  assert.ok(validerRegistre(registre));
  for (const agent of registre.agents) validerFiche(agent, agent.id);
});
