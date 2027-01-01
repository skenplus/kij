// Exécution d'un agent du Registre. Un agent principal peut déléguer à ses
// sous-agents par l'outil « deleguer » (boucle d'outils manuelle) ; un
// sous-agent n'a aucun outil : la profondeur reste bornée à deux niveaux.

import { ErreurRefus, ErreurSortie, appeler, texteDe } from "./client.js";
import { PLAFONDS } from "./config.js";
import { ErreurRegle, anonymiser } from "./regles.js";
import { trouver } from "./registre.js";

export const STATUTS_EXECUTABLES = ["Configuré", "Testé", "En service"];
const LONGUEUR_MAX_CONSIGNE = 20000;

function outilDeleguer(sousAgents) {
  return {
    name: "deleguer",
    description:
      "Confie une sous-tâche précise à l'un de tes sous-agents déclarés et renvoie sa réponse. " +
      "À utiliser seulement pour une tâche qui relève de la responsabilité du sous-agent. " +
      `Sous-agents : ${sousAgents.map((s) => `${s.id} (${s.nom}) : ${s.responsabilite}`).join(" ; ")}.`,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["sous_agent", "consigne"],
      properties: {
        sous_agent: { type: "string", enum: sousAgents.map((s) => s.id), description: "Identifiant du sous-agent." },
        consigne: { type: "string", description: "Consigne complète et autonome, avec les données utiles." },
      },
    },
  };
}

function erreurOutil(id, contenu) {
  return { type: "tool_result", tool_use_id: id, is_error: true, content: contenu };
}

export async function executerAgent(registre, id, entree, { client, budget, profondeur = 1, trace = [] }) {
  const agent = trouver(registre, id);
  if (!agent) throw new ErreurRegle(`Agent introuvable : ${id}.`);
  if (!STATUTS_EXECUTABLES.includes(agent.statut)) {
    throw new ErreurRegle(`${id} est au statut « ${agent.statut} » : exécution refusée.`);
  }
  if (profondeur > PLAFONDS.profondeur) throw new ErreurRegle(`${id} : profondeur ${profondeur} interdite.`);

  const sousAgents =
    agent.type === "agent" && profondeur < PLAFONDS.profondeur
      ? (agent.sous_agents ?? [])
          .map((sid) => trouver(registre, sid))
          .filter((s) => s && s.parent === agent.id && STATUTS_EXECUTABLES.includes(s.statut))
      : [];
  const outils = sousAgents.length ? [outilDeleguer(sousAgents)] : undefined;
  const autorises = new Set(sousAgents.map((s) => s.id));

  const { texte } = anonymiser(entree);
  const messages = [{ role: "user", content: texte }];
  trace.push({ agent: id, profondeur, evenement: "debut" });

  for (let tour = 0; tour < PLAFONDS.toursExecution; tour += 1) {
    const message = await appeler(client, budget, {
      model: agent.ia.modele,
      system: agent.prompt_systeme,
      messages,
      output_config: { effort: agent.effort ?? "medium" },
      cache_control: { type: "ephemeral" },
      ...(outils ? { tools: outils } : {}),
    });

    const appelsOutil = (message.content ?? []).filter((b) => b.type === "tool_use");
    if (message.stop_reason !== "tool_use" || !appelsOutil.length) {
      trace.push({ agent: id, profondeur, evenement: "fin", tours: tour + 1 });
      return { texte: texteDe(message), trace };
    }

    // Le tour de l'assistant est rendu tel quel (blocs de réflexion compris).
    messages.push({ role: "assistant", content: message.content });
    const resultats = [];
    for (const bloc of appelsOutil) {
      const { sous_agent: cible, consigne } = bloc.input ?? {};
      if (bloc.name !== "deleguer" || !outils) {
        resultats.push(erreurOutil(bloc.id, `Outil inconnu : ${bloc.name}.`));
      } else if (!autorises.has(cible)) {
        resultats.push(erreurOutil(bloc.id, `Sous-agent non autorisé : ${cible}. Choix possibles : ${[...autorises].join(", ")}.`));
      } else if (typeof consigne !== "string" || !consigne.trim() || consigne.length > LONGUEUR_MAX_CONSIGNE) {
        resultats.push(erreurOutil(bloc.id, `Consigne invalide (texte de 1 à ${LONGUEUR_MAX_CONSIGNE} caractères).`));
      } else {
        trace.push({ agent: id, profondeur, evenement: "delegation", vers: cible });
        try {
          const reponse = await executerAgent(registre, cible, consigne, { client, budget, profondeur: profondeur + 1, trace });
          resultats.push({ type: "tool_result", tool_use_id: bloc.id, content: reponse.texte || "(réponse vide)" });
        } catch (erreur) {
          // Refus ou sortie tronquée d'un sous-agent : le parent est prévenu et s'adapte.
          // Interrupteur, plafonds et règles remontent et arrêtent tout.
          if (!(erreur instanceof ErreurRefus || erreur instanceof ErreurSortie)) throw erreur;
          resultats.push(erreurOutil(bloc.id, `Échec du sous-agent ${cible} : ${erreur.message}`));
        }
      }
    }
    messages.push({ role: "user", content: resultats });
  }
  throw new ErreurSortie(`${id} : plus de ${PLAFONDS.toursExecution} tours d'outils sans réponse finale.`);
}
