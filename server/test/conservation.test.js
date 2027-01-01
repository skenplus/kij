// Palier 3 : conservation avec accord, chiffrement, suppression, durée limitée, journal sans texte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { chiffrer, codeValide, dechiffrer, identifiantDepuisCode, nouveauCode } from "../src/lib/coffre.js";
import { conserverResultat, joursDeConservation, MENTION_VERSION, retrouverResultat } from "../src/lib/conservation.js";
import { creerStockage, creerStockageMemoire, creerStockageSupabase, StockageError } from "../src/lib/stockage.js";

const EMAIL = "alice.martin@example.com";
const TEXTE = `Bonjour, je suis Alice (${EMAIL}). Je voudrai un rendez-vous pour mon dossier.`;

function fauxClaude() {
  const create = async (params) => {
    const champs = params.output_config?.format?.schema?.required ?? [];
    let objet;
    if (champs.includes("indices")) objet = { type: "courriel", sous_type: "demande", langue: "français", indices: ["Bonjour"], confiance: "élevé" };
    else if (champs.includes("texte_corrige")) {
      objet = {
        texte_corrige: "Bonjour, je suis Alice ([EMAIL_1]). Je voudrais un rendez-vous pour mon dossier.",
        corrections: [{ avant: "voudrai", apres: "voudrais", type: "grammaire", explication: "Conditionnel." }],
        objectif_detecte: "Demander un rendez-vous.",
        type_contenu: "courriel",
        confiance: "élevé",
        limites: "Aucune.",
      };
    } else if (champs.includes("plan_action")) {
      objet = {
        resume_executif: "Demande de rendez-vous.", analyse_principale: "Courriel court et poli.", points_cles: ["Rendez-vous"],
        plan_action: [{ action: "Proposer deux créneaux", echeance: "cette semaine", priorite: "moyenne" }],
        competences_detectees: [], competences_manquantes: [], sources_a_verifier: [], confiance: "élevé", limites: "Aucune.",
      };
    } else if (champs.includes("coherent")) {
      objet = { coherent: true, contradictions: [], affirmations_non_etayees: [], points_a_verifier: [], confiance: "élevé", justification: "Fidèle." };
    } else throw new Error("schéma inconnu");
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(objet) }] };
  };
  return { messages: { create }, beta: { messages: { create } } };
}

async function requete(app, methode, chemin, corps) {
  const serveur = app.listen(0);
  try {
    const { port } = serveur.address();
    const options = { method: methode };
    if (corps instanceof FormData) options.body = corps;
    else if (corps) Object.assign(options, { headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
    const r = await fetch(`http://127.0.0.1:${port}${chemin}`, options);
    const texte = await r.text();
    return { status: r.status, body: texte ? JSON.parse(texte) : null, entetes: r.headers };
  } finally {
    serveur.close();
  }
}

// --- Coffre ---

test("coffre : le code a 24 caractères et l'identifiant en base est une empreinte", () => {
  const code = nouveauCode();
  assert.ok(codeValide(code));
  assert.equal(code.length, 24);
  assert.match(identifiantDepuisCode(code), /^[0-9a-f]{64}$/);
  assert.equal(identifiantDepuisCode(code), identifiantDepuisCode(code));
  assert.notEqual(identifiantDepuisCode(code), identifiantDepuisCode(nouveauCode()));
  assert.ok(!codeValide("trop-court") && !codeValide(null) && !codeValide("a".repeat(23) + "!"));
});

test("coffre : chiffre et déchiffre ; un autre code ou un contenu modifié échoue", () => {
  const code = nouveauCode();
  const boite = chiffrer({ texte: TEXTE }, code);
  assert.ok(!JSON.stringify(boite).includes("alice"));
  assert.deepEqual(dechiffrer(boite, code), { texte: TEXTE });
  assert.throws(() => dechiffrer(boite, nouveauCode()));
  const modifie = { ...boite, contenu_chiffre: Buffer.from("x" + Buffer.from(boite.contenu_chiffre, "base64").toString("latin1"), "latin1").toString("base64") };
  assert.throws(() => dechiffrer(modifie, code));
});

// --- Stockage mémoire ---

test("mémoire : lit, supprime et purge selon la date d'expiration", async () => {
  let t = Date.parse("2027-01-01T00:00:00Z");
  const stockage = creerStockageMemoire({ maintenant: () => t });
  const { code } = await conserverResultat(stockage, { confiance: "moyen", sections: [{ id: "x", titre: "X", contenu: TEXTE }] }, { mode: "complet", jours: 2, maintenant: t });
  assert.equal((await retrouverResultat(stockage, code)).sections[0].contenu, TEXTE);
  t += 3 * 24 * 60 * 60 * 1000;
  assert.equal(await retrouverResultat(stockage, code), null, "expiré : plus lisible");
  assert.equal(await stockage.purgerExpirees(), 1);
  assert.equal(stockage.taille(), 0);
});

test("conservation : la durée est bornée de 1 à 90 jours, 30 par défaut", () => {
  assert.equal(joursDeConservation(undefined), 30);
  assert.equal(joursDeConservation("7"), 7);
  assert.equal(joursDeConservation(0), 30);
  assert.equal(joursDeConservation(365), 30);
  assert.equal(joursDeConservation("abc"), 30);
});

// --- Stockage Supabase (API REST simulée) ---

function fauxSupabase(reponses = []) {
  const appels = [];
  const fetch = async (url, options) => {
    appels.push({ url, ...options });
    const r = reponses.shift() ?? { status: 201, corps: "" };
    return new Response(typeof r.corps === "string" ? r.corps : JSON.stringify(r.corps), { status: r.status });
  };
  return { appels, fetch };
}

test("Supabase : enregistre par l'API REST, avec la clé en en-tête et sans texte en clair", async () => {
  const faux = fauxSupabase();
  const stockage = creerStockageSupabase({ url: "https://projet.supabase.co/", cle: "cle-de-test", fetch: faux.fetch });
  const { code } = await conserverResultat(stockage, { confiance: "moyen", sections: [{ id: "x", titre: "X", contenu: TEXTE }] }, { mode: "complet" });
  const [appel] = faux.appels;
  assert.equal(appel.url, "https://projet.supabase.co/rest/v1/analyses");
  assert.equal(appel.method, "POST");
  assert.equal(appel.headers.apikey, "cle-de-test");
  assert.equal(appel.headers.Authorization, "Bearer cle-de-test");
  assert.ok(!appel.body.includes(EMAIL) && !appel.body.includes("Alice") && !appel.body.includes(code), "ni texte ni code");
  const ligne = JSON.parse(appel.body);
  assert.equal(ligne.id, identifiantDepuisCode(code));
  assert.equal(ligne.mention_version, MENTION_VERSION);
  assert.ok(ligne.consentement_le && ligne.expire_le > ligne.cree_le);
});

test("Supabase : lecture filtrée sur l'expiration, suppression et purge", async () => {
  const faux = fauxSupabase([{ status: 200, corps: [] }, { status: 200, corps: [{ id: "a" }] }, { status: 200, corps: [{ id: "a" }, { id: "b" }] }]);
  const stockage = creerStockageSupabase({ url: "https://projet.supabase.co", cle: "k", fetch: faux.fetch, maintenant: () => Date.parse("2027-01-01T00:00:00Z") });
  assert.equal(await stockage.lireAnalyse("abc"), null);
  assert.match(faux.appels[0].url, /\/analyses\?id=eq\.abc&expire_le=gt\.2027-01-01T00%3A00%3A00\.000Z&select=\*$/);
  assert.equal(await stockage.supprimerAnalyse("abc"), true);
  assert.equal(faux.appels[1].method, "DELETE");
  assert.equal(await stockage.purgerExpirees(), 2);
  assert.match(faux.appels[2].url, /expire_le=lte\./);
});

test("Supabase : une erreur devient StockageError, sans reprendre le corps de la réponse", async () => {
  const faux = fauxSupabase([{ status: 500, corps: `valeur envoyée ${EMAIL}` }]);
  const stockage = creerStockageSupabase({ url: "https://p.supabase.co", cle: "k", fetch: faux.fetch });
  await assert.rejects(stockage.lireAnalyse("x"), (e) => e instanceof StockageError && !e.message.includes(EMAIL));
  const injoignable = creerStockageSupabase({ url: "https://p.supabase.co", cle: "k", fetch: async () => { throw new TypeError("fetch failed"); } });
  await assert.rejects(injoignable.journaliser({}), StockageError);
});

test("choix du stockage : Supabase seulement si les deux variables sont définies", () => {
  assert.equal(creerStockage({ env: {} }).nom, "mémoire");
  assert.equal(creerStockage({ env: { SUPABASE_URL: "https://p.supabase.co" } }).nom, "mémoire");
  assert.equal(creerStockage({ env: { SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" } }).nom, "Supabase");
});

// --- Routes ---

test("/analyze sans accord : rien n'est conservé, le journal ne contient aucun texte", async () => {
  const stockage = creerStockageMemoire();
  const app = createApp({ anthropic: fauxClaude(), stockage });
  const r = await requete(app, "POST", "/analyze", { texte: TEXTE });
  assert.equal(r.status, 200);
  assert.equal(r.body.conservation, undefined);
  assert.equal(r.entetes.get("cache-control"), "no-store");
  assert.equal(stockage.taille(), 0);
  await new Promise((f) => setImmediate(f));
  assert.equal(stockage.journal.length, 1);
  const [evt] = stockage.journal;
  assert.deepEqual(
    { evenement: evt.evenement, mode: evt.mode, genre: evt.genre, statut: evt.statut, confiance: evt.confiance, type_contenu: evt.type_contenu, conserve: evt.conserve },
    { evenement: "analyse", mode: "complet", genre: "texte saisi", statut: 200, confiance: "élevé", type_contenu: "courriel", conserve: false }
  );
  assert.ok(!JSON.stringify(stockage.journal).includes("Alice"));
});

test("/analyze avec accord : code remis, contenu chiffré, relecture puis suppression", async () => {
  const stockage = creerStockageMemoire();
  const app = createApp({ anthropic: fauxClaude(), stockage, conservationJours: 7 });
  const r = await requete(app, "POST", "/analyze", { texte: TEXTE, conserver: true });
  assert.equal(r.status, 200);
  const { code, expire_le, jours } = r.body.conservation;
  assert.ok(codeValide(code));
  assert.equal(jours, 7);
  assert.ok(Date.parse(expire_le) > Date.now());
  assert.equal(stockage.taille(), 1);
  const stocke = JSON.stringify(stockage.lignes());
  assert.ok(!stocke.includes(EMAIL) && !stocke.includes("Alice") && !stocke.includes(code), "stockage illisible sans le code");

  const lu = await requete(app, "GET", `/analyses/${code}`);
  assert.equal(lu.status, 200);
  assert.deepEqual(lu.body.sections, r.body.sections);
  assert.ok(lu.body.sections[0].contenu.includes(EMAIL), "données remises pour la personne qui a le code");
  assert.equal(lu.entetes.get("cache-control"), "no-store");

  assert.equal((await requete(app, "DELETE", `/analyses/${code}`)).status, 204);
  assert.equal((await requete(app, "GET", `/analyses/${code}`)).status, 404);
  assert.equal((await requete(app, "DELETE", `/analyses/${code}`)).status, 404);
  assert.equal(stockage.taille(), 0);
});

test("/analyze par formulaire : la case cochée (« on ») vaut accord", async () => {
  const stockage = creerStockageMemoire();
  const app = createApp({ anthropic: fauxClaude(), stockage });
  const f = new FormData();
  f.append("fichier", new Blob([TEXTE]), "message.txt");
  f.append("mode", "correction");
  f.append("conserver", "on");
  const r = await requete(app, "POST", "/analyze", f);
  assert.equal(r.status, 200);
  assert.ok(codeValide(r.body.conservation.code));
  assert.equal(stockage.taille(), 1);
});

test("/analyses : code mal formé ou inconnu → 404, sans toucher au stockage pour un code mal formé", async () => {
  const stockage = creerStockageMemoire();
  let lectures = 0;
  const espion = { ...stockage, lireAnalyse: async (id) => { lectures += 1; return stockage.lireAnalyse(id); } };
  const app = createApp({ anthropic: fauxClaude(), stockage: espion });
  assert.equal((await requete(app, "GET", "/analyses/pas-un-code")).status, 404);
  assert.equal(lectures, 0);
  assert.equal((await requete(app, "GET", `/analyses/${nouveauCode()}`)).status, 404);
  assert.equal(lectures, 1);
});

test("stockage en panne : l'analyse est quand même rendue, avec un avertissement", async () => {
  const panne = async () => { throw new StockageError("Supabase a répondu 503."); };
  const stockage = { ...creerStockageMemoire(), enregistrerAnalyse: panne, journaliser: panne, lireAnalyse: panne };
  const app = createApp({ anthropic: fauxClaude(), stockage });
  const r = await requete(app, "POST", "/analyze", { texte: TEXTE, conserver: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.sections.length, 12);
  assert.match(r.body.conservation.erreur, /n'a pas pu être conservé/);
  assert.equal((await requete(app, "GET", `/analyses/${nouveauCode()}`)).status, 502);
});
