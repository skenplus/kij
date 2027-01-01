// Essai réel du noyau (preuve du palier 2) : envoie les documents de test à /analyze
// et compare le type détecté au type attendu.
// Chaque document déclenche 4 à 6 appels facturés à l'API Claude.
//
//   node scripts/essai-documents.mjs [URL du serveur]
//   (par défaut : https://kij-chat-server.onrender.com)

import fs from "node:fs";

const URL_SERVEUR = (process.argv[2] || "https://kij-chat-server.onrender.com").replace(/\/$/, "");
const DOSSIER = new URL("../test/fixtures/", import.meta.url);

const CAS = [
  ["documents/cv.txt", ["cv"]],
  ["documents/contrat.txt", ["contrat"]],
  ["documents/facture.txt", ["facture"]],
  ["documents/rapport.txt", ["rapport"]],
  ["documents/texte-fautif.txt", ["courriel", "lettre"]],
];

let reussis = 0;
for (const [nom, attendus] of CAS) {
  const formulaire = new FormData();
  formulaire.append("fichier", new Blob([fs.readFileSync(new URL(nom, DOSSIER))]), nom.split("/").pop());
  const debut = Date.now();
  let ligne;
  try {
    const reponse = await fetch(`${URL_SERVEUR}/analyze`, {
      method: "POST",
      body: formulaire,
      signal: AbortSignal.timeout(240000),
    });
    const corps = await reponse.json();
    const duree = ((Date.now() - debut) / 1000).toFixed(1);
    if (!reponse.ok) {
      ligne = `ÉCHEC  ${nom} : HTTP ${reponse.status} ${corps.erreur ?? ""}`;
    } else {
      const typeDetecte = corps.sections.find((s) => s.id === "type_contenu").contenu.split(/[\s(—]/)[0];
      const ok = attendus.includes(typeDetecte);
      if (ok) reussis += 1;
      ligne = `${ok ? "OK    " : "ÉCART "} ${nom} : attendu ${attendus.join(" ou ")}, détecté ${typeDetecte}, confiance finale ${corps.confiance}, ${duree} s`;
    }
  } catch (erreur) {
    ligne = `ÉCHEC  ${nom} : ${erreur.name} ${erreur.message}`;
  }
  console.log(ligne);
}
console.log(`\n${reussis}/${CAS.length} documents bien classés.`);
process.exitCode = reussis === CAS.length ? 0 : 1;
