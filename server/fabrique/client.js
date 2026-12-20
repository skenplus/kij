// Appels à l'API Claude (Messages API) avec interrupteur, plafonds de coût,
// sorties structurées et repli côté serveur en cas de refus.

import Anthropic from "@anthropic-ai/sdk";
import { MODELES, lireLimites } from "./config.js";

export class ErreurArret extends Error {
  constructor() {
    super("Fabrique arrêtée : FABRIQUE_ACTIVE vaut 0.");
    this.name = "ErreurArret";
  }
}

export class ErreurBudget extends Error {
  constructor(message) {
    super(message);
    this.name = "ErreurBudget";
  }
}

export class ErreurRefus extends Error {
  constructor(categorie) {
    super(`Le modèle a refusé la demande (catégorie : ${categorie ?? "non précisée"}).`);
    this.name = "ErreurRefus";
    this.categorie = categorie ?? null;
  }
}

export class ErreurSortie extends Error {
  constructor(message) {
    super(message);
    this.name = "ErreurSortie";
  }
}

// Erreurs qui doivent arrêter toute la mission, sans nouvel essai.
export const estArret = (e) => e instanceof ErreurArret || e instanceof ErreurBudget;

export function creerClient() {
  // Résout ANTHROPIC_API_KEY (ou ANTHROPIC_AUTH_TOKEN, ou un profil `ant auth login`).
  return new Anthropic();
}

export class Budget {
  constructor(env = process.env) {
    this.env = env;
    this.limites = lireLimites(env);
    this.appels = 0;
    this.coutUsd = 0;
    this.jetons = { entree: 0, sortie: 0, cache_lu: 0, cache_ecrit: 0 };
    this.parModele = {};
  }

  // Avant chaque appel : interrupteur relu à chaud, puis plafonds.
  verifier() {
    if (!lireLimites(this.env).active) throw new ErreurArret();
    if (this.appels >= this.limites.maxAppels) {
      throw new ErreurBudget(`Plafond d'appels atteint (${this.limites.maxAppels}, FABRIQUE_MAX_APPELS).`);
    }
    if (this.coutUsd >= this.limites.plafondUsd) {
      throw new ErreurBudget(`Plafond de coût atteint (${this.coutUsd.toFixed(4)} $ ≥ ${this.limites.plafondUsd} $, FABRIQUE_PLAFOND_USD).`);
    }
  }

  enregistrer(modeleDemande, modeleServi, usage = {}) {
    // Un repli peut être servi par un modèle hors catalogue : on applique alors le tarif demandé.
    const tarif = MODELES[modeleServi] ?? MODELES[modeleDemande];
    const entree = usage.input_tokens ?? 0;
    const sortie = usage.output_tokens ?? 0;
    const lu = usage.cache_read_input_tokens ?? 0;
    const ecrit = usage.cache_creation_input_tokens ?? 0;
    const cout = (entree * tarif.entree + sortie * tarif.sortie + lu * tarif.lecture_cache + ecrit * tarif.entree * 1.25) / 1e6;
    this.appels += 1;
    this.coutUsd += cout;
    this.jetons.entree += entree;
    this.jetons.sortie += sortie;
    this.jetons.cache_lu += lu;
    this.jetons.cache_ecrit += ecrit;
    const cle = modeleServi ?? modeleDemande;
    this.parModele[cle] = (this.parModele[cle] ?? 0) + 1;
  }

  resume() {
    return {
      appels: this.appels,
      cout_estime_usd: Number(this.coutUsd.toFixed(4)),
      jetons: { ...this.jetons },
      par_modele: { ...this.parModele },
      plafonds: { appels: this.limites.maxAppels, usd: this.limites.plafondUsd },
    };
  }
}

export function texteDe(message) {
  return (message.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

// Un appel, en streaming (longues sorties sans délai d'expiration HTTP).
export async function appeler(client, budget, params) {
  const requete = {
    max_tokens: budget.limites.maxTokens,
    thinking: { type: "adaptive" },
    ...params,
  };
  if (MODELES[params.model]?.fallbacks) {
    // Repli côté serveur si le modèle décline pour raison de politique d'usage.
    requete.betas = ["server-side-fallback-2026-07-01"];
    requete.fallbacks = "default";
  }

  let message;
  for (let essai = 0; ; essai += 1) {
    budget.verifier();
    try {
      message = await client.beta.messages.stream(requete).finalMessage();
      break;
    } catch (erreur) {
      // Les erreurs d'API sont déjà réessayées par le SDK : on les remonte.
      // Une entrée d'outil illisible ou une connexion coupée en cours de flux : deux nouveaux essais.
      if (erreur instanceof Anthropic.APIError || essai >= 2) throw erreur;
    }
  }

  budget.enregistrer(params.model, message.model, message.usage);
  if (message.stop_reason === "refusal") throw new ErreurRefus(message.stop_details?.category);
  if (message.stop_reason === "max_tokens") {
    throw new ErreurSortie(`Sortie tronquée (max_tokens = ${requete.max_tokens}) ; augmenter FABRIQUE_MAX_TOKENS.`);
  }
  return message;
}

// Un appel dont la réponse est contrainte par un schéma JSON (sorties structurées).
export async function appelerJSON(client, budget, { modele, effort, system, contenu, schema }) {
  const message = await appeler(client, budget, {
    model: modele,
    system,
    messages: [{ role: "user", content: contenu }],
    output_config: { effort, format: { type: "json_schema", schema } },
  });
  const texte = texteDe(message);
  try {
    return JSON.parse(texte);
  } catch {
    throw new ErreurSortie(`Réponse JSON illisible (${texte.slice(0, 120)}…).`);
  }
}
