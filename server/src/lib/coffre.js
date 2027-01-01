// Coffre des résultats conservés : chaque résultat est chiffré avec une clé tirée du code
// remis à la personne, et rangé sous une empreinte de ce code. Le stockage (Supabase ou mémoire)
// ne reçoit jamais le code ni le texte en clair : sans le code, le contenu est illisible.

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

// 18 octets aléatoires (144 bits) écrits en base64url : 24 caractères.
export const FORMAT_CODE = /^[A-Za-z0-9_-]{24}$/;

export function nouveauCode() {
  return randomBytes(18).toString("base64url");
}

export function codeValide(code) {
  return typeof code === "string" && FORMAT_CODE.test(code);
}

// Identifiant en base : empreinte SHA-256 du code, jamais le code lui-même.
export function identifiantDepuisCode(code) {
  return createHash("sha256").update(`kij:analyse:id:${code}`).digest("hex");
}

function cleDepuisCode(code) {
  return Buffer.from(hkdfSync("sha256", code, "kij:coffre", "kij:analyse:chiffrement", 32));
}

// AES-256-GCM : confidentialité et intégrité (un contenu modifié ne se déchiffre pas).
export function chiffrer(objet, code) {
  const iv = randomBytes(12);
  const chiffreur = createCipheriv("aes-256-gcm", cleDepuisCode(code), iv);
  const contenu = Buffer.concat([chiffreur.update(JSON.stringify(objet), "utf8"), chiffreur.final()]);
  return {
    contenu_chiffre: contenu.toString("base64"),
    iv: iv.toString("base64"),
    tag: chiffreur.getAuthTag().toString("base64"),
  };
}

export function dechiffrer({ contenu_chiffre, iv, tag }, code) {
  const dechiffreur = createDecipheriv("aes-256-gcm", cleDepuisCode(code), Buffer.from(iv, "base64"));
  dechiffreur.setAuthTag(Buffer.from(tag, "base64"));
  const clair = Buffer.concat([dechiffreur.update(Buffer.from(contenu_chiffre, "base64")), dechiffreur.final()]);
  return JSON.parse(clair.toString("utf8"));
}
