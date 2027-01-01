import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { isReponseValide, SECTIONS } from "../src/lib/format.js";

// Faux client Claude : enregistre les requêtes et renvoie une réponse préparée.
function fauxClaude(reponse) {
  const appels = [];
  const repondre = async (params) => {
    appels.push(params);
    return typeof reponse === "function" ? reponse(params) : reponse;
  };
  return { appels, messages: { create: repondre }, beta: { messages: { create: repondre } } };
}

function reponseJson(objet, stop_reason = "end_turn") {
  return { stop_reason, content: [{ type: "text", text: JSON.stringify(objet) }] };
}

const CORRECTION = {
  texte_corrige: "Bonjour, je vous écris pour ma candidature. Contact : [EMAIL_1].",
  corrections: [
    { avant: "Bonjour je", apres: "Bonjour, je", type: "ponctuation", explication: "Virgule après la salutation." },
    { avant: "ecris", apres: "écris", type: "orthographe", explication: "Accent manquant." },
  ],
  objectif_detecte: "Envoyer une candidature.",
  type_contenu: "courriel",
  confiance: "élevé",
  limites: "Vérifier le nom du destinataire.",
};

async function appeler(app, chemin, corps) {
  const serveur = app.listen(0);
  try {
    const { port } = serveur.address();
    const r = await fetch(`http://127.0.0.1:${port}${chemin}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corps),
    });
    return { status: r.status, body: await r.json() };
  } finally {
    serveur.close();
  }
}

test("/analyze renvoie les 12 sections et remet l'email d'origine", async () => {
  const claude = fauxClaude(reponseJson(CORRECTION));
  const app = createApp({ anthropic: claude });
  const texte = "Bonjour je vous ecris pour ma candidature. Contact : marie.durand@exemple.fr";

  const { status, body } = await appeler(app, "/analyze", { texte, mode: "correction" });

  assert.equal(status, 200);
  assert.ok(isReponseValide(body), JSON.stringify(body));
  assert.equal(body.confiance, "élevé");
  assert.deepEqual(body.sections.map((s) => s.titre), SECTIONS.map((s) => s.titre));
  const livrable = body.sections.find((s) => s.id === "livrable_final").contenu;
  assert.match(livrable, /marie\.durand@exemple\.fr/);
  assert.match(body.sections.find((s) => s.id === "analyse_principale").contenu, /2 correction/);
});

test("aucune donnée personnelle n'est envoyée à Claude", async () => {
  const claude = fauxClaude(reponseJson(CORRECTION));
  const app = createApp({ anthropic: claude });
  const texte =
    "Je suis joignable au 06 12 34 56 78 ou à marie.durand@exemple.fr. " +
    "IBAN FR76 3000 6000 0112 3456 7890 189, sécu 1 85 05 78 006 084 36.";

  await appeler(app, "/analyze", { texte, mode: "correction" });

  const envoye = JSON.stringify(claude.appels[0].messages);
  for (const secret of ["06 12 34 56 78", "marie.durand@exemple.fr", "FR76", "006 084 36"]) {
    assert.ok(!envoye.includes(secret), `fuite : ${secret}`);
  }
  assert.match(envoye, /\[TELEPHONE_1\].*\[EMAIL_1\].*\[IBAN_1\].*\[NIR_1\]/);
});

test("la requête demande une sortie JSON structurée avec repli", async () => {
  const claude = fauxClaude(reponseJson(CORRECTION));
  await appeler(createApp({ anthropic: claude }), "/analyze", { texte: "Un texte.", mode: "correction" });

  const params = claude.appels[0];
  assert.equal(params.model, "claude-opus-5-5");
  assert.equal(params.output_config.format.type, "json_schema");
  assert.equal(params.fallbacks, "default");
  assert.deepEqual(params.betas, ["server-side-fallback-2026-07-01"]);
  assert.match(params.system, /AG-2026-003\.2/, "le prompt vient du registre");
});

test("un autre modèle peut être choisi (sans repli s'il n'en a pas)", async () => {
  const claude = fauxClaude(reponseJson(CORRECTION));
  await appeler(createApp({ anthropic: claude, modelAnalyse: "claude-haiku-5-5" }), "/analyze", {
    texte: "Un texte.",
    mode: "correction",
  });

  assert.equal(claude.appels[0].model, "claude-haiku-5-5");
  assert.equal(claude.appels[0].fallbacks, undefined);
});

test("refus du modèle → 422 avec confiance faible", async () => {
  const claude = fauxClaude({ stop_reason: "refusal", content: [] });
  const { status, body } = await appeler(createApp({ anthropic: claude }), "/analyze", { texte: "Un texte." });
  assert.equal(status, 422);
  assert.equal(body.confiance, "faible");
});

test("réponse illisible → 422", async () => {
  const claude = fauxClaude({ stop_reason: "end_turn", content: [{ type: "text", text: "pas du json" }] });
  const { status } = await appeler(createApp({ anthropic: claude }), "/analyze", { texte: "Un texte." });
  assert.equal(status, 422);
});

test("panne de l'API → 502 sans détails", async () => {
  const claude = fauxClaude(() => {
    throw new Error("réseau coupé");
  });
  const { status, body } = await appeler(createApp({ anthropic: claude }), "/analyze", { texte: "Un texte." });
  assert.equal(status, 502);
  assert.doesNotMatch(JSON.stringify(body), /réseau coupé/);
});

for (const [nom, corps] of [
  ["texte absent", {}],
  ["texte vide", { texte: "   " }],
  ["texte non textuel", { texte: 42 }],
  ["texte trop long", { texte: "a".repeat(10001) }],
]) {
  test(`/analyze refuse : ${nom}`, async () => {
    const claude = fauxClaude(reponseJson(CORRECTION));
    const { status } = await appeler(createApp({ anthropic: claude }), "/analyze", corps);
    assert.equal(status, 400);
    assert.equal(claude.appels.length, 0);
  });
}

test("/chat fonctionne toujours comme avant", async () => {
  const claude = fauxClaude({ content: [{ type: "text", text: "Bonjour !" }] });
  const { status, body } = await appeler(createApp({ anthropic: claude }), "/chat", {
    messages: [{ role: "user", content: "Salut" }],
  });
  assert.equal(status, 200);
  assert.deepEqual(body, { reply: "Bonjour !" });
  const params = claude.appels[0];
  assert.equal(params.model, "claude-haiku-5-5");
  assert.match(params.system[0].text, /aide humanitaire/i);
  assert.deepEqual(params.system[0].cache_control, { type: "ephemeral" });
});

test("/chat ignore le bloc de réflexion et garde le texte", async () => {
  const claude = fauxClaude({
    stop_reason: "end_turn",
    content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Voici les démarches." }],
  });
  const { body } = await appeler(createApp({ anthropic: claude }), "/chat", {
    messages: [{ role: "user", content: "Je cherche un logement" }],
  });
  assert.equal(body.reply, "Voici les démarches.");
});

test("/chat : un refus du modèle donne une réponse sûre avec les numéros d'urgence", async () => {
  const claude = fauxClaude({ stop_reason: "refusal", content: [] });
  const { status, body } = await appeler(createApp({ anthropic: claude }), "/chat", {
    messages: [{ role: "user", content: "..." }],
  });
  assert.equal(status, 200);
  assert.match(body.reply, /112/);
});

test("/chat : le modèle se règle par variable", async () => {
  const claude = fauxClaude({ content: [{ type: "text", text: "ok" }] });
  await appeler(createApp({ anthropic: claude, modelChat: "claude-sonnet-5-5" }), "/chat", {
    messages: [{ role: "user", content: "Salut" }],
  });
  assert.equal(claude.appels[0].model, "claude-sonnet-5-5");
});
