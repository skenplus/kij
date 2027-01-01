#!/usr/bin/env node
// Fabrique autonome d'agents KIJ — ligne de commande.
//
//   node fabrique/cli.js mission "<texte de la mission>"
//   node fabrique/cli.js mission --fichier <chemin.md>
//   node fabrique/cli.js executer <AG-AAAA-NNN> "<entrée>"
//   node fabrique/cli.js etat
//   node fabrique/cli.js verifier
//   node fabrique/cli.js exporter

import "dotenv/config";
import fs from "node:fs";
import { Budget, creerClient } from "./client.js";
import { DOSSIER_REGISTRE } from "./config.js";
import { executerAgent } from "./executeur.js";
import { lancerMission } from "./pipeline.js";
import { ErreurRegle, validerRegistre } from "./regles.js";
import { chargerRegistre, exporter, journaliser } from "./registre.js";

const [commande, ...args] = process.argv.slice(2);

function usage() {
  console.log(`Usage :
  npm run fabrique -- mission "<texte>"          crée l'équipe d'agents d'une mission, sans intervention humaine
  npm run fabrique -- mission --fichier <chemin> idem, mission lue dans un fichier
  npm run fabrique -- executer <id> "<entrée>"   exécute un agent du Registre (délégation aux sous-agents comprise)
  npm run fabrique -- etat                       liste les agents du Registre
  npm run fabrique -- verifier                   contrôle agents.json et régénère les exports
  npm run fabrique -- exporter                   régénère registre.csv, fiches et exports Claude Code

Variables : ANTHROPIC_API_KEY (ou « ant auth login »), FABRIQUE_ACTIVE=0 pour tout arrêter,
FABRIQUE_MAX_APPELS (60), FABRIQUE_PLAFOND_USD (3), FABRIQUE_MAX_TOKENS (32000), FABRIQUE_REGISTRE.`);
}

async function main() {
  const registre = chargerRegistre(DOSSIER_REGISTRE);
  switch (commande) {
    case "mission": {
      const texte = args[0] === "--fichier" ? fs.readFileSync(args[1], "utf8") : args.join(" ");
      if (!texte.trim()) return usage();
      const rapport = await lancerMission(texte);
      console.log(`Mission ${rapport.idMission}${rapport.arret ? ` — ARRÊT : ${rapport.arret}` : ""}`);
      for (const a of rapport.agents) console.log(`  ${a.id.padEnd(14)} ${a.nom.padEnd(32)} ${a.ia.modele.padEnd(18)} ${a.statut} (${a.preuve.niveau})`);
      for (const r of rapport.reutilises) console.log(`  ${r.id.padEnd(14)} ${r.nom.padEnd(32)} réutilisé`);
      console.log(`Coût estimé : ${rapport.budget.cout_estime_usd} $ en ${rapport.budget.appels} appels. Rapport : ${rapport.fichier}`);
      process.exitCode = rapport.arret ? 2 : 0;
      return;
    }
    case "executer": {
      const [id, ...reste] = args;
      if (!id || !reste.length) return usage();
      const budget = new Budget();
      const resultat = await executerAgent(registre, id, reste.join(" "), { client: creerClient(), budget });
      console.log(resultat.texte);
      console.error(`\n[${resultat.trace.filter((t) => t.evenement === "delegation").length} délégation(s), ${budget.resume().cout_estime_usd} $ estimés]`);
      journaliser(DOSSIER_REGISTRE, { evenement: "execution", agent: id, budget: budget.resume() });
      return;
    }
    case "etat":
      for (const a of registre.agents) {
        console.log(`${a.id.padEnd(14)} ${(a.type === "sous-agent" ? `  └ ${a.nom}` : a.nom).padEnd(34)} ${a.ia.modele.padEnd(18)} ${a.statut} (${a.preuve.niveau})`);
      }
      return;
    case "verifier":
    case "exporter":
      validerRegistre(registre);
      exporter(DOSSIER_REGISTRE, registre);
      console.log(`Registre valide : ${registre.agents.length} agents. Exports régénérés dans ${DOSSIER_REGISTRE}.`);
      return;
    default:
      usage();
  }
}

main().catch((erreur) => {
  console.error(erreur instanceof ErreurRegle ? `${erreur.message}\n- ${erreur.details.join("\n- ")}` : erreur.message);
  process.exitCode = 1;
});
