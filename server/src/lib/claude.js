// Client Claude commun aux agents : une requête, une réponse JSON validée par schéma.

export const MODELE_PAR_DEFAUT = "claude-opus-5-5";

// Repli côté serveur si le modèle refuse une demande légitime : Opus 5.5 et Sonnet 5.5.
// Haiku 5.5 n'a pas de repli côté serveur.
const AVEC_REPLI = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export class RefusError extends Error {}
export class ReponseInvalideError extends Error {}

export function createAsk(client, { model: modeleParDefaut = MODELE_PAR_DEFAUT } = {}) {
  return async function ask({ system, user, schema, model = modeleParDefaut, effort, maxTokens = 16000 }) {
    const response = await client.beta.messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { ...(effort ? { effort } : {}), format: { type: "json_schema", schema } },
      ...(AVEC_REPLI.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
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
