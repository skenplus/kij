import assert from "node:assert/strict";
import { test } from "node:test";
import { Budget, ErreurSortie } from "../client.js";
import { executerAgent } from "../executeur.js";
import { ErreurRegle } from "../regles.js";
import { chargerRegistre, trouver } from "../registre.js";
import { ENV, clientSimule, deleguer, refus, registreTemporaire, texte } from "./aides.js";

const contexte = (reponses, env = ENV) => ({ client: clientSimule(reponses), budget: new Budget(env) });

test("un agent délègue à son sous-agent, qui n'a aucun outil", async () => {
  const registre = chargerRegistre(registreTemporaire());
  const ctx = contexte([deleguer("AG-2026-002.1", "Relis cette fiche."), texte("Conforme."), texte("Verdict final.")]);
  const { texte: sortie, trace } = await executerAgent(registre, "AG-2026-002", "Fiche à juger.", ctx);

  assert.equal(sortie, "Verdict final.");
  assert.deepEqual(trace.filter((t) => t.evenement === "delegation").map((t) => t.vers), ["AG-2026-002.1"]);
  const [parent1, sous, parent2] = ctx.client.appels;
  assert.deepEqual(parent1.tools[0].input_schema.properties.sous_agent.enum, ["AG-2026-002.1"]);
  assert.equal(parent1.tools[0].eager_input_streaming, true);
  assert.equal(sous.tools, undefined, "un sous-agent ne reçoit pas l'outil deleguer");
  assert.equal(sous.model, "claude-sonnet-5-5");
  // Le tour de l'assistant revient tel quel, suivi du résultat de l'outil.
  assert.equal(parent2.messages[1].content[0].type, "tool_use");
  assert.deepEqual(parent2.messages[2].content[0], { type: "tool_result", tool_use_id: "toolu_1", content: "Conforme." });
  assert.equal(ctx.budget.appels, 3);
});

test("délégation hors liste : résultat en erreur, sans exécution", async () => {
  const registre = chargerRegistre(registreTemporaire());
  const ctx = contexte([deleguer("AG-2026-001.1", "Analyse."), texte("Je continue seul.")]);
  const { texte: sortie } = await executerAgent(registre, "AG-2026-002", "Entrée.", ctx);
  assert.equal(sortie, "Je continue seul.");
  const resultat = ctx.client.appels[1].messages[2].content[0];
  assert.equal(resultat.is_error, true);
  assert.match(resultat.content, /non autorisé/);
});

test("refus d'un sous-agent : le parent reçoit une erreur et conclut", async () => {
  const registre = chargerRegistre(registreTemporaire());
  const ctx = contexte([deleguer("AG-2026-002.1", "Relis."), refus(), texte("Sans relecture.")]);
  const { texte: sortie } = await executerAgent(registre, "AG-2026-002", "Entrée.", ctx);
  assert.equal(sortie, "Sans relecture.");
  assert.equal(ctx.client.appels[2].messages[2].content[0].is_error, true);
});

test("statut Suspendu : exécution refusée sans appel", async () => {
  const registre = chargerRegistre(registreTemporaire());
  trouver(registre, "AG-2026-002").statut = "Suspendu";
  const ctx = contexte([]);
  await assert.rejects(executerAgent(registre, "AG-2026-002", "Entrée.", ctx), ErreurRegle);
  assert.equal(ctx.client.appels.length, 0);
});

test("trop de tours d'outils : arrêt borné", async () => {
  const registre = chargerRegistre(registreTemporaire());
  const boucle = Array.from({ length: 8 }, (_, i) => [deleguer("AG-2026-002.1", "Encore.", `toolu_${i}`), texte("ok")]).flat();
  await assert.rejects(executerAgent(registre, "AG-2026-002", "Entrée.", contexte(boucle)), ErreurSortie);
});

test("l'entrée est anonymisée avant l'appel", async () => {
  const registre = chargerRegistre(registreTemporaire());
  const ctx = contexte([texte("ok")]);
  await executerAgent(registre, "AG-2026-001.1", "Mission pour marie@example.org", ctx);
  assert.equal(ctx.client.appels[0].messages[0].content, "Mission pour [EMAIL_1]");
});
