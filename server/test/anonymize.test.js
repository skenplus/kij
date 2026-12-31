import { test } from "node:test";
import assert from "node:assert/strict";
import { anonymize, contientSecret, restore } from "../src/lib/anonymize.js";

const CAS = [
  ["EMAIL", "Écrivez à jean.dupont@exemple.fr demain."],
  ["TELEPHONE", "Appelez le 06 12 34 56 78."],
  ["TELEPHONE", "Appelez le 0612345678."],
  ["TELEPHONE", "Appelez le +33 6 12 34 56 78."],
  ["TELEPHONE", "Appelez le 01.23.45.67.89."],
  ["TELEPHONE", "Call +44 20 7946 0958 now."],
  ["IBAN", "IBAN : FR76 3000 6000 0112 3456 7890 189"],
  ["IBAN", "IBAN : FR7630006000011234567890189"],
  ["NIR", "N° sécu : 1 85 05 78 006 084 36"],
  ["NIR", "N° sécu : 185057800608436"],
  ["NIR", "N° sécu : 2 90 12 2A 004 123 45"],
  ["CARTE", "Carte 4111 1111 1111 1111 exp 12/28"],
];

for (const [type, phrase] of CAS) {
  test(`masque ${type} : ${phrase}`, () => {
    const { texte, compteurs } = anonymize(phrase);
    assert.equal(compteurs[type], 1, `attendu 1 ${type}, obtenu ${JSON.stringify(compteurs)} -> ${texte}`);
    assert.match(texte, new RegExp(`\\[${type}_1\\]`));
    assert.doesNotMatch(texte, /\d{6,}/, "aucune longue suite de chiffres ne doit rester");
  });
}

test("ne masque pas les nombres ordinaires", () => {
  const phrase = "Le 12 mars 2025, 150 personnes sont venues ; budget 4 500 €, code postal 75011.";
  const { texte, compteurs } = anonymize(phrase);
  assert.deepEqual(compteurs, {});
  assert.equal(texte, phrase);
});

test("ne masque pas une suite de 16 chiffres qui échoue au contrôle de Luhn", () => {
  const { compteurs } = anonymize("Référence 1234 5678 9012 3456");
  assert.equal(compteurs.CARTE, undefined);
});

test("même valeur = même jeton, et restore remet les originaux", () => {
  const phrase = "Mail a@b.fr puis a@b.fr, et c@d.fr ; tél 06 12 34 56 78.";
  const { texte, table } = anonymize(phrase);
  assert.equal(texte, "Mail [EMAIL_1] puis [EMAIL_1], et [EMAIL_2] ; tél [TELEPHONE_1].");
  assert.equal(restore(texte, table), phrase);
});

test("restore laisse intacts les jetons inconnus", () => {
  const { table } = anonymize("a@b.fr");
  assert.equal(restore("[EMAIL_1] et [EMAIL_9]", table), "a@b.fr et [EMAIL_9]");
});

test("masque aussi les secrets (clé d'API, mot de passe écrit en clair)", () => {
  const { texte, compteurs } = anonymize("Clé sk-ant-api03-abcdefghijklmnop et mot de passe : Azerty123!");
  assert.equal(compteurs.SECRET, 2);
  assert.doesNotMatch(texte, /sk-ant|Azerty/);
  assert.ok(contientSecret("token=abcd1234"));
  assert.ok(!contientSecret("Nommer la variable ANTHROPIC_API_KEY, jamais sa valeur."));
});
