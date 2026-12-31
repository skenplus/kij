// Étape B : réception d'un fichier et extraction de son texte, en mémoire uniquement.
// Rien n'est écrit sur le disque ni dans les journaux.

import path from "node:path";
import multer from "multer";

export const TAILLE_MAX = 5 * 1024 * 1024; // 5 Mo
export const MAX_TEXTE_FICHIER = 20000; // caractères analysés au plus
const DECOMPRESSE_MAX = 50 * 1024 * 1024; // garde-fou contre les archives piégées (DOCX)

const EXT_TEXTE = new Set([
  ".txt", ".md", ".csv", ".tsv", ".json", ".xml", ".html", ".css",
  ".js", ".ts", ".py", ".java", ".c", ".cpp", ".cs", ".go", ".rb", ".php", ".sql",
  ".sh", ".ps1", ".bat", ".cmd", ".yml", ".yaml",
]);
const EXT_IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);

export const FORMATS_ACCEPTES =
  "PDF, DOCX, TXT, MD, CSV, fichiers de code, images (signalées seulement)";

export class FichierRefuseError extends Error {
  constructor(message, status = 415) {
    super(message);
    this.status = status;
  }
}

export const recevoirFichier = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAILLE_MAX, files: 1, fields: 5 },
}).single("fichier");

// Somme des tailles décompressées déclarées dans le répertoire central d'une archive ZIP.
export function tailleDecompresseeZip(buffer) {
  const min = Math.max(0, buffer.length - 65557);
  let fin = -1;
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new FichierRefuseError("Fichier DOCX illisible.", 422);
  const entrees = buffer.readUInt16LE(fin + 10);
  let pos = buffer.readUInt32LE(fin + 16);
  let total = 0;
  for (let n = 0; n < entrees; n++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new FichierRefuseError("Fichier DOCX illisible.", 422);
    }
    total += buffer.readUInt32LE(pos + 24);
    pos += 46 + buffer.readUInt16LE(pos + 28) + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);
  }
  return total;
}

function decoderTexte(buffer) {
  if (buffer.includes(0)) throw new FichierRefuseError("Ce fichier n'est pas un texte lisible.", 415);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
  } catch {
    throw new FichierRefuseError("Le texte doit être encodé en UTF-8.", 415);
  }
}

async function extrairePdf(buffer) {
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new FichierRefuseError("Ce fichier n'est pas un PDF valide.", 415);
  }
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const resultat = await parser.getText({ first: 50 });
    return { texte: resultat.text ?? "", pages: resultat.total };
  } catch {
    throw new FichierRefuseError("PDF illisible ou protégé.", 422);
  } finally {
    await parser.destroy().catch(() => {});
  }
}

async function extraireDocx(buffer) {
  if (buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new FichierRefuseError("Ce fichier n'est pas un DOCX valide.", 415);
  }
  if (tailleDecompresseeZip(buffer) > DECOMPRESSE_MAX) {
    throw new FichierRefuseError("Fichier DOCX trop volumineux une fois décompressé.", 413);
  }
  const { default: mammoth } = await import("mammoth");
  try {
    const resultat = await mammoth.extractRawText({ buffer });
    return { texte: resultat.value ?? "" };
  } catch {
    throw new FichierRefuseError("Fichier DOCX illisible.", 422);
  }
}

export async function extraireTexte({ buffer, originalname }) {
  const extension = path.extname(originalname ?? "").toLowerCase();
  let extrait;

  if (extension === ".pdf") extrait = { genre: "pdf", ...(await extrairePdf(buffer)) };
  else if (extension === ".docx") extrait = { genre: "docx", ...(await extraireDocx(buffer)) };
  else if (EXT_IMAGE.has(extension)) return { genre: "image", extension, texte: "", tronque: false };
  else if (EXT_TEXTE.has(extension)) extrait = { genre: "texte", texte: decoderTexte(buffer) };
  else throw new FichierRefuseError(`Format non pris en charge. Formats acceptés : ${FORMATS_ACCEPTES}.`, 415);

  const texte = extrait.texte.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!texte) {
    throw new FichierRefuseError(
      "Aucun texte n'a pu être extrait (document scanné ou vide ?). Collez le texte à la place.",
      422
    );
  }
  const tronque = texte.length > MAX_TEXTE_FICHIER;
  return {
    ...extrait,
    extension,
    texte: tronque ? texte.slice(0, MAX_TEXTE_FICHIER) : texte,
    tronque,
  };
}
