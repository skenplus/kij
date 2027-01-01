import { readFileSync } from "node:fs";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { createAsk, RefusError, ReponseInvalideError } from "./lib/claude.js";
import { AgentIndisponibleError, chargerAgentsNoyau } from "./lib/agents.js";
import { extraireTexte, FichierRefuseError, recevoirFichier, TAILLE_MAX } from "./lib/extract.js";
import { corrigerTexte } from "./agents/linguistique.js";
import { analyserDocument, signalerImage } from "./agents/orchestrateur.js";
import { TYPES_CONTENU } from "./agents/detection.js";
import { creerStockageMemoire } from "./lib/stockage.js";
import {
  CONSERVATION_JOURS,
  conserverResultat,
  joursDeConservation,
  retrouverResultat,
  supprimerResultat,
} from "./lib/conservation.js";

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

// La personne coche « conserver » : booléen en JSON, texte dans un formulaire multipart.
function demandeConservation(corps) {
  const v = corps?.conserver;
  return v === true || v === "true" || v === "on";
}

// Type détecté, pour le journal : premier mot de la section 3 s'il fait partie de la liste connue.
function typeDepuisReponse(reponse) {
  const section = reponse.sections?.find((s) => s.id === "type_contenu");
  const mot = section?.contenu?.split(/[\s(—,]/)[0];
  return TYPES_CONTENU.includes(mot) ? mot : null;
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
  stockage = creerStockageMemoire(),
  conservationJours = CONSERVATION_JOURS,
}) {
  const joursConservation = joursDeConservation(conservationJours);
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
      const debut = Date.now();
      let entree;
      // Journal d'exécution : ni texte, ni nom de fichier, ni adresse IP.
      const noter = (statut, extra = {}) =>
        stockage
          .journaliser({ evenement: "analyse", mode, genre: entree?.genre ?? null, statut, duree_ms: Date.now() - debut, ...extra })
          .catch((erreur) => console.error("Journal indisponible:", erreur?.name));
      // Résultats et erreurs peuvent contenir des données personnelles : aucun cache.
      res.set("Cache-Control", "no-store");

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
        if (error instanceof FichierRefuseError) {
          noter(error.status);
          return res.status(error.status).json({ erreur: error.message });
        }
        console.error("Erreur d'extraction:", error?.name);
        noter(422);
        return res.status(422).json({ erreur: "Fichier illisible." });
      }

      if (entree.genre === "image") {
        noter(200, { confiance: "faible" });
        return res.json(signalerImage(entree));
      }

      if (!consommer()) {
        noter(429);
        return res.status(429).json({ erreur: "Le nombre d'analyses prévu pour aujourd'hui est atteint. Réessayez demain." });
      }

      try {
        const reponse =
          mode === "correction"
            ? await corrigerTexte(entree.texte, { ask, agent: agents.linguistique })
            : await analyserDocument(entree, { ask, agents });
        const typeContenu = typeDepuisReponse(reponse);

        let conservation;
        if (demandeConservation(req.body)) {
          try {
            conservation = await conserverResultat(stockage, reponse, { mode, typeContenu, jours: joursConservation });
            stockage.purgerExpirees().catch((erreur) => console.error("Purge impossible:", erreur?.name));
          } catch (erreur) {
            console.error("Conservation impossible:", erreur?.name);
            conservation = { erreur: "Le résultat n'a pas pu être conservé. Copiez-le ou téléchargez-le." };
          }
        }

        noter(200, { confiance: reponse.confiance, type_contenu: typeContenu, conserve: Boolean(conservation?.code) });
        res.json(conservation ? { ...reponse, conservation } : reponse);
      } catch (error) {
        // Ne jamais journaliser le texte : il peut contenir des données personnelles.
        if (error instanceof AgentIndisponibleError) {
          noter(503);
          return res.status(503).json({ erreur: error.message });
        }
        if (error instanceof RefusError || error instanceof ReponseInvalideError) {
          noter(422);
          return res.status(422).json({ erreur: error.message, confiance: "faible" });
        }
        console.error("Erreur /analyze:", error?.name, error?.status ?? "");
        noter(502);
        res.status(502).json({ erreur: "Erreur serveur IA. Merci de réessayer plus tard." });
      }
    }
  );

  // Résultats conservés avec accord : le code remis à la personne suffit pour les lire ou les effacer.
  const limiteCodes = limiteur("erreur", "Trop de requêtes. Merci de réessayer dans une minute.", 20);
  const INTROUVABLE = { erreur: "Aucun résultat pour ce code : code inconnu, supprimé ou expiré." };

  app.get("/analyses/:code", limiteCodes, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const resultat = await retrouverResultat(stockage, req.params.code);
      if (!resultat) return res.status(404).json(INTROUVABLE);
      res.json(resultat);
    } catch (erreur) {
      console.error("Lecture impossible:", erreur?.name);
      res.status(502).json({ erreur: "Stockage indisponible. Réessayez plus tard." });
    }
  });

  app.delete("/analyses/:code", limiteCodes, async (req, res) => {
    try {
      const supprime = await supprimerResultat(stockage, req.params.code);
      if (!supprime) return res.status(404).json(INTROUVABLE);
      stockage.journaliser({ evenement: "suppression", statut: 204 }).catch(() => {});
      res.status(204).end();
    } catch (erreur) {
      console.error("Suppression impossible:", erreur?.name);
      res.status(502).json({ erreur: "Stockage indisponible. Réessayez plus tard." });
    }
  });

  return app;
}
