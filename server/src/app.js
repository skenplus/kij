import { readFileSync } from "node:fs";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { createAsk, RefusError, ReponseInvalideError } from "./lib/claude.js";
import { AgentIndisponibleError, chargerAgentsNoyau } from "./lib/agents.js";
import { extraireTexte, FichierRefuseError, recevoirFichier, TAILLE_MAX } from "./lib/extract.js";
import { corrigerTexte } from "./agents/linguistique.js";
import { analyserDocument, signalerImage } from "./agents/orchestrateur.js";

// Le chat s'appuie sur le prompt de la plateforme d'aide humanitaire et professionnelle.
const SYSTEM_PROMPT = readFileSync(
  new URL("../../prompts/plateforme_aide_humanitaire_professionnelle.md", import.meta.url),
  "utf8"
);

// Haiku 5.5 : rapide et peu coûteux pour la conversation (prix à revérifier).
export const MODELE_CHAT = "claude-haiku-5-5";

const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 4000;
export const MAX_TEXTE = 10000;
export const ANALYSES_PAR_JOUR = 50;

function isValidConversation(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return false;
  }
  return messages.every(
    (m) =>
      m &&
      (m.role === "user" || m.role === "assistant") &&
      typeof m.content === "string" &&
      m.content.trim().length > 0 &&
      m.content.length <= MAX_MESSAGE_LENGTH
  );
}

function limiteur(cleMessage, message, max = 20) {
  return rateLimit({
    windowMs: 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { [cleMessage]: message },
  });
}

// Plafond global d'analyses par jour (UTC) : borne le coût de /analyze, qui appelle plusieurs agents.
function quotaJournalier(max) {
  let jour = "";
  let compte = 0;
  return function consommer() {
    const aujourdhui = new Date().toISOString().slice(0, 10);
    if (aujourdhui !== jour) {
      jour = aujourdhui;
      compte = 0;
    }
    if (compte >= max) return false;
    compte += 1;
    return true;
  };
}

// /analyze accepte du JSON { texte, mode } ou un formulaire multipart avec un champ « fichier ».
function lireCorps(req, res, next) {
  if (!req.is("multipart/form-data")) return express.json({ limit: "64kb" })(req, res, next);
  recevoirFichier(req, res, (erreur) => {
    if (!erreur) return next();
    if (erreur.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ erreur: `Fichier trop volumineux (${TAILLE_MAX / 1024 / 1024} Mo au plus).` });
    }
    return res.status(400).json({ erreur: "Envoi de fichier invalide : un seul fichier, dans le champ « fichier »." });
  });
}

export function createApp({
  anthropic,
  allowedOrigins = [],
  modelAnalyse,
  modelDetection,
  modelChat = MODELE_CHAT,
  analysesParJour = ANALYSES_PAR_JOUR,
  registre,
}) {
  const ask = createAsk(anthropic);
  const agents = chargerAgentsNoyau({ chemin: registre, modelAnalyse, modelDetection });
  const consommer = quotaJournalier(Number.isFinite(analysesParJour) && analysesParJour >= 0 ? analysesParJour : ANALYSES_PAR_JOUR);

  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: allowedOrigins.length > 0 ? allowedOrigins : false }));

  app.get("/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.post(
    "/chat",
    limiteur("reply", "Trop de requêtes. Merci de réessayer dans une minute."),
    express.json({ limit: "20kb" }),
    async (req, res) => {
      const { messages } = req.body ?? {};

      if (!isValidConversation(messages)) {
        return res.status(400).json({
          reply: "Requête invalide : fournissez un tableau de messages non vide (1 à 20 messages, 4000 caractères max chacun).",
        });
      }

      try {
        const response = await anthropic.messages.create({
          model: modelChat,
          max_tokens: 8000,
          // Le prompt système, stable, est mis en cache : les appels suivants coûtent moins.
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          output_config: { effort: "low" },
          messages,
        });

        if (response.stop_reason === "refusal") {
          return res.json({
            reply:
              "Je ne peux pas répondre à cette demande. En cas d'urgence, appelez le 112 " +
              "(ou le 15 pour le SAMU, le 17 pour la police, le 18 pour les pompiers).",
          });
        }

        // La réponse peut commencer par un bloc de réflexion : on ne garde que le texte.
        const reply = (response.content ?? [])
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();

        res.json({ reply: reply || "Désolé, je n'ai pas pu générer de réponse." });
      } catch (error) {
        console.error("Erreur API Claude:", error);
        res.status(502).json({ reply: "Erreur serveur IA. Merci de réessayer plus tard." });
      }
    }
  );

  app.post(
    "/analyze",
    limiteur("erreur", "Trop de requêtes. Merci de réessayer dans une minute.", 5),
    lireCorps,
    async (req, res) => {
      const mode = req.body?.mode === "correction" ? "correction" : "complet";
      let entree;

      try {
        if (req.file) {
          entree = await extraireTexte(req.file);
        } else {
          const { texte } = req.body ?? {};
          if (typeof texte !== "string" || !texte.trim() || texte.length > MAX_TEXTE) {
            return res.status(400).json({
              erreur: `Requête invalide : fournissez { "texte": "..." } non vide (${MAX_TEXTE} caractères maximum) ou un fichier.`,
            });
          }
          entree = { genre: "texte saisi", texte, tronque: false };
        }
      } catch (error) {
        if (error instanceof FichierRefuseError) return res.status(error.status).json({ erreur: error.message });
        console.error("Erreur d'extraction:", error?.name);
        return res.status(422).json({ erreur: "Fichier illisible." });
      }

      if (entree.genre === "image") return res.json(signalerImage(entree));

      if (!consommer()) {
        return res.status(429).json({ erreur: "Le nombre d'analyses prévu pour aujourd'hui est atteint. Réessayez demain." });
      }

      try {
        const reponse =
          mode === "correction"
            ? await corrigerTexte(entree.texte, { ask, agent: agents.linguistique })
            : await analyserDocument(entree, { ask, agents });
        res.json(reponse);
      } catch (error) {
        // Ne jamais journaliser le texte : il peut contenir des données personnelles.
        if (error instanceof AgentIndisponibleError) return res.status(503).json({ erreur: error.message });
        if (error instanceof RefusError || error instanceof ReponseInvalideError) {
          return res.status(422).json({ erreur: error.message, confiance: "faible" });
        }
        console.error("Erreur /analyze:", error?.name, error?.status ?? "");
        res.status(502).json({ erreur: "Erreur serveur IA. Merci de réessayer plus tard." });
      }
    }
  );

  return app;
}
