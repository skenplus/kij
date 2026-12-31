import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { createApp } from "./src/app.js";

const PORT = process.env.PORT || 3000;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY manquante. Définissez-la dans les variables d'environnement.");
  process.exit(1);
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const app = createApp({
  anthropic,
  allowedOrigins: ALLOWED_ORIGINS,
  modelAnalyse: process.env.KIJ_MODEL_ANALYSE || undefined,
  modelDetection: process.env.KIJ_MODEL_DETECTION || undefined,
  modelChat: process.env.KIJ_MODEL_CHAT || undefined,
  analysesParJour: process.env.KIJ_ANALYSES_PAR_JOUR ? Number(process.env.KIJ_ANALYSES_PAR_JOUR) : undefined,
});

app.listen(PORT, () => {
  console.log(`Serveur de chat KIJ démarré sur le port ${PORT}`);
});
