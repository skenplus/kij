import { readFileSync } from "node:fs";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { createAsk, RefusError, ReponseInvalideError } from "./lib/claude.js";
import { corrigerTexte } from "./agents/linguistique.js";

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

function limiteur(cleMessage, message) {
  return rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { [cleMessage]: message },
  });
}

export function createApp({ anthropic, allowedOrigins = [], modelAnalyse, modelChat = MODELE_CHAT }) {
  const ask = createAsk(anthropic, modelAnalyse ? { model: modelAnalyse } : {});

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
    limiteur("erreur", "Trop de requêtes. Merci de réessayer dans une minute."),
    express.json({ limit: "64kb" }),
    async (req, res) => {
      const { texte } = req.body ?? {};

      if (typeof texte !== "string" || !texte.trim() || texte.length > MAX_TEXTE) {
        return res.status(400).json({
          erreur: `Requête invalide : fournissez { "texte": "..." } non vide, ${MAX_TEXTE} caractères maximum.`,
        });
      }

      try {
        res.json(await corrigerTexte(texte, { ask }));
      } catch (error) {
        // Ne jamais journaliser le texte : il peut contenir des données personnelles.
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
