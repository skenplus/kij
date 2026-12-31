// Étapes B et C : chaîne complète (détection, linguistique, rapport, qualité), fichiers, garde-fous.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { isReponseValide } from "../src/lib/format.js";
import { REGISTRE_PAR_DEFAUT } from "../src/lib/agents.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);
const lire = (nom) => fs.readFileSync(new URL(nom, FIXTURES));

const DETECTION = { type: "facture", sous_type: "facture de prestation", langue: "français", indices: ["TVA", "Total TTC"], confiance: "élevé" };
const CORRECTION = {
  texte_corrige: "Facture 2026-118 pour [EMAIL_1] : 3 heures de maintenance, total 216 € TTC.",
  corrections: [{ avant: "maintenence", apres: "maintenance", type: "orthographe", explication: "Faute de frappe." }],
  objectif_detecte: "Facturer une prestation de maintenance.",
  type_contenu: "facture",
  confiance: "élevé",
  limites: "Vérifier le taux de TVA.",
};
const RAPPORT = {
  resume_executif: "Facture de 216 € TTC à régler sous 30 jours.",
  analyse_principale: "Montants cohérents : 180 € HT et 36 € de TVA.",
  points_cles: ["TVA à 20 %", "Échéance à 30 jours"],
  plan_action: [{ action: "Vérifier le calcul de TVA", echeance: "aujourd'hui", priorite: "haute" }],
  competences_detectees: ["facturation"],
  competences_manquantes: ["vérification comptable"],
  sources_a_verifier: [{ reference: "Code général des impôts, taux de TVA", officielle: true, statut: "bien établi" }],
  confiance: "élevé",
  limites: "Taux de TVA à confirmer selon la prestation.",
};
const qualite = (confiance) => ({
  coherent: confiance !== "faible",
  contradictions: confiance === "faible" ? ["Le total ne correspond pas au détail."] : [],
  affirmations_non_etayees: [],
  points_a_verifier: ["Taux de TVA applicable"],
  confiance,
  justification: confiance === "faible" ? "Erreur de total." : "Rapport fidèle au document.",
});

// Faux Claude : reconnaît l'agent appelé à son schéma de sortie.
function fauxClaude({ qualites = ["élevé"] } = {}) {
  const appels = [];
  const file = [...qualites];
  const create = async (params) => {
    appels.push(params);
    const champs = params.output_config?.format?.schema?.required ?? [];
    let objet;
    if (champs.includes("indices")) objet = DETECTION;
    else if (champs.includes("texte_corrige")) objet = CORRECTION;
    else if (champs.includes("plan_action")) objet = RAPPORT;
    else if (champs.includes("coherent")) objet = qualite(file.length > 1 ? file.shift() : file[0]);
    else throw new Error("schéma inconnu");
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(objet) }] };
  };
  return { appels, messages: { create }, beta: { messages: { create } } };
}

const agent = (appels, cle) => appels.filter((p) => p.output_config.format.schema.required.includes(cle));

async function envoyer(app, chemin, corps) {
  const serveur = app.listen(0);
  try {
    const { port } = serveur.address();
    const options =
      corps instanceof FormData
        ? { method: "POST", body: corps }
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) };
    const r = await fetch(`http://127.0.0.1:${port}${chemin}`, options);
    return { status: r.status, body: await r.json() };
  } finally {
    serveur.close();
  }
}

function formulaire(nom, contenu, extra = {}) {
  const f = new FormData();
  f.append("fichier", new Blob([contenu]), nom);
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  return f;
}

const TEXTE = "Facture 2026-118 pour paul.martin@exemple.fr : 3 heures de maintenence, total 216 € TTC.";

test("chaîne complète : 4 agents, 12 sections, confiance du contrôle qualité", async () => {
  const claude = fauxClaude();
  const { status, body } = await envoyer(createApp({ anthropic: claude }), "/analyze", { texte: TEXTE });

  assert.equal(status, 200);
  assert.ok(isReponseValide(body), JSON.stringify(body));
  assert.equal(body.confiance, "élevé");
  assert.equal(claude.appels.length, 4);
  const section = (id) => body.sections.find((s) => s.id === id).contenu;
  assert.match(section("type_contenu"), /facture/);
  assert.match(section("rapport_automatique"), /Plan d'action[\s\S]*Vérifier le calcul de TVA/);
  assert.match(section("sources"), /source officielle, bien établi/);
  assert.match(section("agents_actives"), /AG-2026-003\.1[\s\S]*AG-2026-003\.2[\s\S]*AG-2026-004[\s\S]*AG-2026-002\.2/);
  assert.match(section("livrable_final"), /paul\.martin@exemple\.fr/, "l'e-mail est remis dans la réponse");
});

test("aucune donnée personnelle n'atteint un agent, quel qu'il soit", async () => {
  const claude = fauxClaude();
  await envoyer(createApp({ anthropic: claude }), "/analyze", {
    texte: `${TEXTE} Tél. 06 12 34 56 78, IBAN FR76 3000 6000 0112 3456 7890 189.`,
  });
  const envoye = JSON.stringify(claude.appels.map((p) => p.messages));
  for (const fuite of ["paul.martin", "06 12 34 56 78", "FR76"]) assert.ok(!envoye.includes(fuite), fuite);
});

test("modèles : détection légère, qualité sur un autre modèle que le rapport", async () => {
  const claude = fauxClaude();
  await envoyer(createApp({ anthropic: claude }), "/analyze", { texte: TEXTE });
  const modele = (cle) => agent(claude.appels, cle)[0].model;
  assert.equal(modele("indices"), "claude-haiku-5-5");
  assert.equal(modele("texte_corrige"), "claude-opus-5-5");
  assert.equal(modele("plan_action"), "claude-opus-5-5");
  assert.equal(modele("coherent"), "claude-sonnet-5-5");
  assert.equal(agent(claude.appels, "indices")[0].fallbacks, undefined, "pas de repli pour Haiku");
});

test("si le rapport passe sur Sonnet, la qualité passe sur Opus", async () => {
  const claude = fauxClaude();
  await envoyer(createApp({ anthropic: claude, modelAnalyse: "claude-sonnet-5-5" }), "/analyze", { texte: TEXTE });
  assert.equal(agent(claude.appels, "plan_action")[0].model, "claude-sonnet-5-5");
  assert.equal(agent(claude.appels, "coherent")[0].model, "claude-opus-5-5");
});

test("qualité faible : une seule relance du rapport, avec les remarques", async () => {
  const claude = fauxClaude({ qualites: ["faible", "moyen"] });
  const { body } = await envoyer(createApp({ anthropic: claude }), "/analyze", { texte: TEXTE });

  const rapports = agent(claude.appels, "plan_action");
  assert.equal(rapports.length, 2);
  assert.match(rapports[1].messages[0].content, /Remarques du contrôle qualité[\s\S]*Le total ne correspond pas/);
  assert.equal(body.confiance, "moyen");
  assert.match(body.sections.find((s) => s.id === "actions_appliquees").contenu, /relancé une fois/);
});

test("qualité toujours faible : pas de deuxième relance, confiance faible affichée", async () => {
  const claude = fauxClaude({ qualites: ["faible"] });
  const { body } = await envoyer(createApp({ anthropic: claude }), "/analyze", { texte: TEXTE });
  assert.equal(claude.appels.length, 6);
  assert.equal(body.confiance, "faible");
  assert.match(body.sections.find((s) => s.id === "limites_confiance").contenu, /Contradictions relevées/);
});

const dossiers = [];
after(() => dossiers.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

test("un agent suspendu au registre ne tourne pas : 503, aucun appel", async () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kij-registre-"));
  dossiers.push(dossier);
  const registre = JSON.parse(fs.readFileSync(REGISTRE_PAR_DEFAUT, "utf8"));
  registre.agents.find((a) => a.id === "AG-2026-004").statut = "Suspendu";
  const chemin = path.join(dossier, "agents.json");
  fs.writeFileSync(chemin, JSON.stringify(registre));

  const claude = fauxClaude();
  const { status, body } = await envoyer(createApp({ anthropic: claude, registre: chemin }), "/analyze", { texte: TEXTE });
  assert.equal(status, 503);
  assert.match(body.erreur, /AG-2026-004/);
  assert.equal(claude.appels.length, 0);
});

test("plafond journalier atteint : 429 sans appel à Claude", async () => {
  const claude = fauxClaude();
  const app = createApp({ anthropic: claude, analysesParJour: 1 });
  assert.equal((await envoyer(app, "/analyze", { texte: TEXTE })).status, 200);
  const appelsAvant = claude.appels.length;
  const { status } = await envoyer(app, "/analyze", { texte: TEXTE });
  assert.equal(status, 429);
  assert.equal(claude.appels.length, appelsAvant);
});

test("le chat reste disponible même si /analyze a atteint son plafond", async () => {
  const claude = fauxClaude();
  claude.messages.create = async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Bonjour" }] });
  const app = createApp({ anthropic: claude, analysesParJour: 0 });
  const { status, body } = await envoyer(app, "/chat", { messages: [{ role: "user", content: "Salut" }] });
  assert.equal(status, 200);
  assert.equal(body.reply, "Bonjour");
});

// --- Fichiers -----------------------------------------------------------------

test("fichier PDF : texte extrait puis analysé", async () => {
  const claude = fauxClaude();
  const { status, body } = await envoyer(createApp({ anthropic: claude }), "/analyze", formulaire("facture.pdf", lire("facture.pdf")));
  assert.equal(status, 200, JSON.stringify(body));
  assert.ok(isReponseValide(body));
  assert.match(agent(claude.appels, "texte_corrige")[0].messages[0].content, /FACTURE 2026-118/);
  assert.match(agent(claude.appels, "indices")[0].messages[0].content, /Extension du fichier : \.pdf/);
  assert.match(body.sections.find((s) => s.id === "type_contenu").contenu, /Fichier : pdf/);
});

test("fichier DOCX : texte extrait, mode correction possible", async () => {
  const claude = fauxClaude();
  const { status } = await envoyer(
    createApp({ anthropic: claude }),
    "/analyze",
    formulaire("lettre.docx", lire("lettre.docx"), { mode: "correction" })
  );
  assert.equal(status, 200);
  assert.equal(claude.appels.length, 1);
  assert.match(claude.appels[0].messages[0].content, /candidature au poste de technicien/);
});

test("fichier texte : accepté (CV)", async () => {
  const claude = fauxClaude();
  const { status } = await envoyer(createApp({ anthropic: claude }), "/analyze", formulaire("cv.txt", lire("documents/cv.txt")));
  assert.equal(status, 200);
  assert.ok(!JSON.stringify(claude.appels).includes("camille.exemple@example.com"), "e-mail du CV masqué");
});

test("image : signalée seulement, aucune IA appelée", async () => {
  const claude = fauxClaude();
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const { status, body } = await envoyer(createApp({ anthropic: claude }), "/analyze", formulaire("photo.png", png));
  assert.equal(status, 200);
  assert.ok(isReponseValide(body));
  assert.equal(body.confiance, "faible");
  assert.equal(claude.appels.length, 0);
});

for (const [nom, fichier, contenu, attendu] of [
  ["format inconnu", "programme.exe", Buffer.from("MZ"), 415],
  ["faux PDF", "faux.pdf", Buffer.from("pas un pdf"), 415],
  ["faux DOCX", "faux.docx", Buffer.from("pas un docx"), 415],
  ["texte binaire", "binaire.txt", Buffer.from([0x41, 0x00, 0x42]), 415],
  ["fichier vide", "vide.txt", Buffer.from("   \n "), 422],
  ["fichier trop gros", "gros.txt", Buffer.alloc(5 * 1024 * 1024 + 1, 0x61), 413],
]) {
  test(`fichier refusé (${nom}) : ${attendu}, aucun appel`, async () => {
    const claude = fauxClaude();
    const { status, body } = await envoyer(createApp({ anthropic: claude }), "/analyze", formulaire(fichier, contenu));
    assert.equal(status, attendu, JSON.stringify(body));
    assert.ok(body.erreur);
    assert.equal(claude.appels.length, 0);
  });
}
