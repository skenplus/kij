// Agents du noyau : leurs prompts, modèles et statuts viennent du registre unique
// agents/agents.json (tenu par la fabrique). Les schémas JSON restent dans le code.

import { readFileSync } from "node:fs";
import { modeleJuge } from "../../fabrique/regles.js";

export const REGISTRE_PAR_DEFAUT = new URL("../../../agents/agents.json", import.meta.url);

// Un agent Proposé, Suspendu ou Archivé ne tourne pas en production.
export const STATUTS_EXECUTABLES = ["Configuré", "Testé", "En service"];

export const IDS_NOYAU = {
  orchestrateur: "AG-2026-003",
  detection: "AG-2026-003.1",
  linguistique: "AG-2026-003.2",
  rapport: "AG-2026-004",
  qualite: "AG-2026-002.2",
};

export class AgentIndisponibleError extends Error {}

export function chargerAgentsNoyau({ chemin = REGISTRE_PAR_DEFAUT, modelAnalyse, modelDetection } = {}) {
  const registre = JSON.parse(readFileSync(chemin, "utf8"));
  const agents = {};
  for (const [role, id] of Object.entries(IDS_NOYAU)) {
    const entree = registre.agents.find((a) => a.id === id);
    agents[role] = entree
      ? {
          id,
          nom: entree.nom,
          statut: entree.statut,
          prompt: entree.prompt_systeme,
          modele: entree.ia?.modele,
          effort: entree.effort ?? "medium",
        }
      : { id, nom: role, statut: "Absent" };
  }
  if (modelAnalyse) {
    agents.linguistique.modele = modelAnalyse;
    agents.rapport.modele = modelAnalyse;
  }
  if (modelDetection) agents.detection.modele = modelDetection;
  // Le contrôle qualité tourne toujours sur un autre modèle que l'auteur du rapport.
  if (agents.qualite.modele === agents.rapport.modele) agents.qualite.modele = modeleJuge(agents.rapport.modele);
  return agents;
}

export function verifierExecutables(agents, roles) {
  for (const role of roles) {
    const agent = agents[role];
    if (!agent || !STATUTS_EXECUTABLES.includes(agent.statut)) {
      throw new AgentIndisponibleError(
        `L'agent ${agent?.id ?? role} n'est pas disponible (statut : ${agent?.statut ?? "absent"}).`
      );
    }
  }
}

export function decrireAgent(agent) {
  return `${agent.nom} ${agent.id} (${agent.modele})`;
}
