// Registre des agents : agents.json est la source unique ; registre.csv, les
// fiches Markdown et les exports Claude Code en sont générés.

import fs from "node:fs";
import path from "node:path";
import { MODELES } from "./config.js";

export const ENTETE_CSV =
  "id;nom;type;parent;domaine;projet;role;plateforme;modele;verifie_le;acces;donnees;cout;statut;preuve;date_preuve;source;derniere_utilisation";

const MOTS_VIDES = new Set(
  "le la les un une des de du d l et ou a au aux en dans pour par sur avec sans ce cette ces son sa ses qui que quoi est sont etre faire the of to and".split(" "),
);

export function aujourdHui() {
  return new Date().toISOString().slice(0, 10);
}

export function plierAccents(texte) {
  return String(texte ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function slug(texte, max = 50) {
  const s = plierAccents(texte).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (s.slice(0, max).replace(/-+$/, "") || "mission");
}

// --- Lecture / écriture ----------------------------------------------------

export function chargerRegistre(dossier) {
  const fichier = path.join(dossier, "agents.json");
  if (!fs.existsSync(fichier)) return { version: 1, mis_a_jour: aujourdHui(), agents: [] };
  return JSON.parse(fs.readFileSync(fichier, "utf8"));
}

function ecrire(fichier, contenu) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const temporaire = `${fichier}.tmp`;
  fs.writeFileSync(temporaire, contenu);
  fs.renameSync(temporaire, fichier);
}

export function sauverRegistre(dossier, registre, date = aujourdHui()) {
  registre.mis_a_jour = date;
  registre.agents.sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));
  ecrire(path.join(dossier, "agents.json"), `${JSON.stringify(registre, null, 2)}\n`);
  exporter(dossier, registre);
}

export function journaliser(dossier, evenement, date = new Date().toISOString()) {
  fs.mkdirSync(dossier, { recursive: true });
  fs.appendFileSync(path.join(dossier, "journal.jsonl"), `${JSON.stringify({ date, ...evenement })}\n`);
}

// --- Identifiants ----------------------------------------------------------

export function prochainId(registre, annee = new Date().getFullYear()) {
  const prefixe = `AG-${annee}-`;
  const numeros = registre.agents
    .filter((a) => a.id.startsWith(prefixe) && !a.id.includes("."))
    .map((a) => Number.parseInt(a.id.slice(prefixe.length), 10));
  const suivant = (numeros.length ? Math.max(...numeros) : 0) + 1;
  if (suivant > 999) throw new Error(`Plus d'identifiant libre pour ${annee}.`);
  return `${prefixe}${String(suivant).padStart(3, "0")}`;
}

export function trouver(registre, id) {
  return registre.agents.find((a) => a.id === id);
}

// --- Réutiliser avant de créer --------------------------------------------
// Pré-sélection par mots-clés ; la décision finale revient à l'orchestrateur.

function motsCles(texte) {
  return new Set(
    plierAccents(texte)
      .split(/[^a-z0-9]+/)
      .filter((m) => m.length > 2 && !MOTS_VIDES.has(m)),
  );
}

export function chercherReutilisables(registre, texte, limite = 5) {
  const cible = motsCles(texte);
  if (!cible.size) return [];
  return registre.agents
    .filter((a) => a.type === "agent" && !["Suspendu", "Archivé"].includes(a.statut))
    .map((a) => {
      const mots = motsCles(`${a.nom} ${a.role} ${a.responsabilite} ${a.domaine}`);
      let communs = 0;
      for (const m of mots) if (cible.has(m)) communs += 1;
      return { id: a.id, nom: a.nom, responsabilite: a.responsabilite, statut: a.statut, score: communs / Math.max(mots.size, 1) };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limite);
}

// --- Exports ---------------------------------------------------------------

function champCSV(valeur) {
  const texte = Array.isArray(valeur) ? valeur.join(", ") : String(valeur ?? "");
  const propre = texte.replace(/\r?\n/g, " ");
  return /[;"]/.test(propre) ? `"${propre.replace(/"/g, '""')}"` : propre;
}

export function versCSV(registre) {
  const lignes = registre.agents.map((a) =>
    [
      a.id,
      a.nom,
      a.type,
      a.parent ?? "",
      a.domaine,
      a.projet,
      a.role,
      a.ia?.plateforme,
      a.ia?.modele,
      a.ia?.verifie_le,
      a.acces,
      `${(a.donnees?.autorisees ?? []).join(", ")} (sensibilité : ${a.donnees?.sensibilite ?? "?"})`,
      `${a.cout?.estime ?? ""} / plafond ${a.cout?.plafond ?? ""}`,
      a.statut,
      a.preuve?.niveau,
      a.preuve?.date,
      a.preuve?.source,
      a.derniere_utilisation ?? "",
    ]
      .map(champCSV)
      .join(";"),
  );
  return `${[ENTETE_CSV, ...lignes].join("\n")}\n`;
}

const puces = (liste) => (liste?.length ? liste.map((x) => `- ${x}`).join("\n") : "- (aucun)");

export function versFiche(agent, registre) {
  const parent = agent.parent ? trouver(registre, agent.parent) : null;
  const sous = (agent.sous_agents ?? []).map((id) => trouver(registre, id)).filter(Boolean);
  return `# Fiche agent — ${agent.id} ${agent.nom}

> Fichier généré depuis \`agents/agents.json\` par la fabrique. Modifier agents.json, puis lancer \`npm run fabrique -- exporter\`.

| Champ | Valeur |
|---|---|
| Type | ${agent.type}${parent ? ` (parent : ${parent.id} ${parent.nom})` : ""} |
| Domaine | ${agent.domaine} |
| Projet / mission | ${agent.projet} / ${agent.mission ?? "—"} |
| Rôle | ${agent.role} |
| Responsabilité | ${agent.responsabilite} |
| Sortie et format | ${agent.sortie?.livrable} — ${agent.sortie?.format} |
| IA / modèle / plateforme | ${MODELES[agent.ia?.modele]?.nom ?? agent.ia?.modele} (\`${agent.ia?.modele}\`) / ${agent.ia?.plateforme} — effort \`${agent.effort}\` (vérifié le ${agent.ia?.verifie_le}, source : ${agent.ia?.source}) |
| Critère décisif du choix | ${agent.ia?.critere} |
| Coût estimé / plafond | ${agent.cout?.estime} / ${agent.cout?.plafond} |
| Statut / preuve | ${agent.statut} — ${agent.preuve?.niveau} — ${agent.preuve?.date} — ${agent.preuve?.source} |
| Créé par / le | ${agent.cree_par ?? "—"} / ${agent.cree_le ?? "—"} (version ${agent.version ?? 1}) |
| Sous-agents | ${sous.length ? sous.map((s) => `${s.id} ${s.nom}`).join(", ") : "aucun"} |

## Entrées
${puces(agent.entrees)}

## Accès et outils autorisés
${puces(agent.acces)}

## Données
- Autorisées : ${(agent.donnees?.autorisees ?? []).join(", ") || "(aucune)"}
- Sensibilité : ${agent.donnees?.sensibilite}
- Interdites : ${(agent.donnees?.interdites ?? []).join(", ") || "(aucune)"}

## Critères de réussite
${puces(agent.criteres_reussite)}

## Cas de test
- Entrée : ${agent.cas_test?.entree}
- Attendu : ${agent.cas_test?.attendu}

## Prompt système
\`\`\`text
${agent.prompt_systeme}
\`\`\`

## Journal d'exécution
${agent.journal || "(vide)"}
`;
}

function yaml(valeur) {
  return JSON.stringify(String(valeur ?? "").replace(/\s+/g, " ").trim());
}

// Configuration de sous-agent Claude Code. Livrée dans agents/exports : elle
// n'est active qu'une fois copiée dans .claude/agents/ (étape d'installation).
export function versClaudeCode(agent, registre) {
  const sous = (agent.sous_agents ?? []).map((id) => trouver(registre, id)).filter(Boolean);
  const lignes = [
    "---",
    `name: ${agent.nom}`,
    `description: ${yaml(`${agent.responsabilite} (${agent.id})`)}`,
    "tools: Read, Grep, Glob",
  ];
  if (agent.type === "sous-agent" || !sous.length) lignes.push("disallowedTools: Agent");
  lignes.push(`model: ${MODELES[agent.ia?.modele]?.claude_code ?? "inherit"}`, `effort: ${agent.effort ?? "medium"}`, "---");
  const delegation = sous.length
    ? `\n\nSous-agents à qui déléguer : ${sous.map((s) => `${s.nom} (${s.responsabilite})`).join(" ; ")}.`
    : "";
  return `${lignes.join("\n")}\n${agent.prompt_systeme}${delegation}\n`;
}

export function exporter(dossier, registre) {
  ecrire(path.join(dossier, "registre.csv"), versCSV(registre));
  const dossierFiches = path.join(dossier, "fiches");
  const dossierCC = path.join(dossier, "exports", "claude-code");
  for (const d of [dossierFiches, dossierCC]) {
    fs.mkdirSync(d, { recursive: true });
    for (const f of fs.readdirSync(d)) if (f.endsWith(".md")) fs.rmSync(path.join(d, f));
  }
  for (const agent of registre.agents) {
    ecrire(path.join(dossierFiches, `${agent.id}-${agent.nom}.md`), versFiche(agent, registre));
    ecrire(path.join(dossierCC, `${agent.nom}.md`), versClaudeCode(agent, registre));
  }
}
