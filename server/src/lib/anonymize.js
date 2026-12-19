// Anonymisation RGPD : masque les données personnelles AVANT tout appel externe.
// La table de correspondance reste sur le serveur (jamais envoyée ni journalisée)
// et sert à remettre les vraies valeurs dans la réponse finale.

function luhnValide(chiffres) {
  let somme = 0;
  let double = false;
  for (let i = chiffres.length - 1; i >= 0; i--) {
    let n = Number(chiffres[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    somme += n;
    double = !double;
  }
  return somme % 10 === 0;
}

// L'ordre compte : les motifs les plus longs passent avant les téléphones.
const REGLES = [
  { type: "EMAIL", motif: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { type: "IBAN", motif: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g },
  {
    // N° de sécurité sociale (NIR) : 13 chiffres + clé de 2, Corse 2A/2B acceptée.
    type: "NIR",
    motif: /\b[12][ .]?\d{2}[ .]?\d{2}[ .]?(?:\d{2}|2[AB])[ .]?\d{3}[ .]?\d{3}[ .]?\d{2}\b/g,
  },
  {
    type: "CARTE",
    motif: /\b\d(?:[ -]?\d){12,18}\b/g,
    garder: (valeur) => luhnValide(valeur.replace(/\D/g, "")),
  },
  { type: "TELEPHONE", motif: /(?:\+33[ .-]?|0033[ .-]?|\b0)[1-9](?:[ .-]?\d{2}){4}\b/g },
  { type: "TELEPHONE", motif: /\+\d{1,3}(?:[ .-]?\d{2,4}){2,5}\b/g },
];

export function anonymize(texte) {
  const table = new Map(); // jeton -> valeur d'origine
  const parValeur = new Map(); // valeur -> jeton (même valeur, même jeton)
  const compteurs = {};
  let resultat = texte;

  for (const { type, motif, garder } of REGLES) {
    resultat = resultat.replace(motif, (valeur) => {
      if (garder && !garder(valeur)) return valeur;
      const cle = `${type}:${valeur}`;
      if (parValeur.has(cle)) return parValeur.get(cle);
      compteurs[type] = (compteurs[type] || 0) + 1;
      const jeton = `[${type}_${compteurs[type]}]`;
      parValeur.set(cle, jeton);
      table.set(jeton, valeur);
      return jeton;
    });
  }

  return { texte: resultat, table, compteurs };
}

export function restore(texte, table) {
  if (typeof texte !== "string" || table.size === 0) return texte;
  return texte.replace(/\[[A-Z]+_\d+\]/g, (jeton) => table.get(jeton) ?? jeton);
}
