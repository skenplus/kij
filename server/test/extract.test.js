import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { extraireTexte, MAX_TEXTE_FICHIER, tailleDecompresseeZip } from "../src/lib/extract.js";

const lire = (nom) => fs.readFileSync(new URL(`./fixtures/${nom}`, import.meta.url));

test("PDF : texte et nombre de pages", async () => {
  const r = await extraireTexte({ buffer: lire("facture.pdf"), originalname: "facture.pdf" });
  assert.equal(r.genre, "pdf");
  assert.equal(r.pages, 1);
  assert.match(r.texte, /Total TTC : 216 EUR/);
});

test("DOCX : texte des paragraphes", async () => {
  const r = await extraireTexte({ buffer: lire("lettre.docx"), originalname: "Lettre.DOCX" });
  assert.equal(r.genre, "docx");
  assert.match(r.texte, /Madame, Monsieur,/);
});

test("DOCX : taille décompressée lue dans l'archive", () => {
  const taille = tailleDecompresseeZip(lire("lettre.docx"));
  assert.ok(taille > 500 && taille < 5000, String(taille));
});

test("texte long : coupé à 20 000 caractères et signalé", async () => {
  const r = await extraireTexte({ buffer: Buffer.from("a".repeat(MAX_TEXTE_FICHIER + 10)), originalname: "long.md" });
  assert.equal(r.texte.length, MAX_TEXTE_FICHIER);
  assert.equal(r.tronque, true);
});

test("texte : marque d'ordre des octets retirée, fins de ligne normalisées", async () => {
  const r = await extraireTexte({ buffer: Buffer.from("\uFEFFligne 1\r\nligne 2"), originalname: "note.txt" });
  assert.equal(r.texte, "ligne 1\nligne 2");
});

test("les 5 documents de test sont lisibles", async () => {
  for (const nom of ["cv", "contrat", "facture", "rapport", "texte-fautif"]) {
    const r = await extraireTexte({ buffer: lire(`documents/${nom}.txt`), originalname: `${nom}.txt` });
    assert.ok(r.texte.length > 100, nom);
  }
});
