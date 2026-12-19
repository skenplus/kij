// Client Claude commun aux agents : une requête, une réponse JSON validée par schéma.

export const MODELE_PAR_DEFAUT = "claude-opus-5-5";

// Repli côté serveur si le modèle principal refuse une demande légitime.
// Disponible pour Opus 5.5 ; Haiku n'a pas de repli côté serveur.
const REPLIS = { "claude-opus-5-5": "claude-opus-4-8" };

export class RefusError extends Error {}
export class ReponseInvalideError extends Error {}

export function createAsk(client, { model = MODELE_PAR_DEFAUT } = {}) {
  return async function ask({ system, user, schema, maxTokens = 16000 }) {
    const repli = REPLIS[model];
    const response = await client.beta.messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { format: { type: "json_schema", schema } },
      ...(repli
        ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: [{ model: repli }] }
        : {}),
    });

    if (response.stop_reason === "refusal") {
      throw new RefusError("Le modèle a refusé de traiter ce texte.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new ReponseInvalideError("Réponse tronquée (limite de longueur atteinte).");
    }

    const bloc = response.content.find((b) => b.type === "text");
    try {
      return JSON.parse(bloc?.text ?? "");
    } catch {
      throw new ReponseInvalideError("Réponse du modèle illisible.");
    }
  };
}
