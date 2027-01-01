// Stockage des résultats conservés (avec accord) et du journal d'exécution.
// Deux implémentations, même interface :
//   - Supabase, par son API REST, si SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont définies ;
//   - mémoire sinon (perdue au redémarrage du serveur), pour les essais et les tests.
// Les lignes d'analyse arrivent déjà chiffrées (voir coffre.js) ; le journal ne contient aucun texte.

export class StockageError extends Error {
  constructor(message) {
    super(message);
    this.name = "StockageError";
  }
}

const MAX_JOURNAL_MEMOIRE = 1000;

export function creerStockageMemoire({ maintenant = () => Date.now() } = {}) {
  const analyses = new Map();
  const journal = [];
  const expiree = (ligne) => Date.parse(ligne.expire_le) <= maintenant();

  return {
    nom: "mémoire",
    journal,
    async enregistrerAnalyse(ligne) {
      analyses.set(ligne.id, structuredClone(ligne));
    },
    async lireAnalyse(id) {
      const ligne = analyses.get(id);
      return ligne && !expiree(ligne) ? structuredClone(ligne) : null;
    },
    async supprimerAnalyse(id) {
      return analyses.delete(id);
    },
    async purgerExpirees() {
      let n = 0;
      for (const [id, ligne] of analyses) {
        if (expiree(ligne)) {
          analyses.delete(id);
          n += 1;
        }
      }
      return n;
    },
    async journaliser(evenement) {
      journal.push({ cree_le: new Date(maintenant()).toISOString(), ...evenement });
      if (journal.length > MAX_JOURNAL_MEMOIRE) journal.shift();
    },
    taille: () => analyses.size,
    lignes: () => [...analyses.values()].map((l) => structuredClone(l)),
  };
}

export function creerStockageSupabase({ url, cle, fetch = globalThis.fetch, maintenant = () => Date.now() }) {
  if (!url || !cle) throw new StockageError("SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requises.");
  const base = `${url.replace(/\/+$/, "")}/rest/v1`;
  const entetes = { apikey: cle, Authorization: `Bearer ${cle}`, "Content-Type": "application/json" };
  const horodatage = () => encodeURIComponent(new Date(maintenant()).toISOString());

  async function appel(chemin, options = {}) {
    let reponse;
    try {
      reponse = await fetch(`${base}${chemin}`, {
        ...options,
        headers: { ...entetes, ...options.headers },
        signal: AbortSignal.timeout(10000),
      });
    } catch (erreur) {
      throw new StockageError(`Supabase injoignable (${erreur.name}).`);
    }
    // Le corps d'erreur n'est pas repris : il pourrait citer des valeurs envoyées.
    if (!reponse.ok) throw new StockageError(`Supabase a répondu ${reponse.status}.`);
    return reponse;
  }

  return {
    nom: "Supabase",
    async enregistrerAnalyse(ligne) {
      await appel("/analyses", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(ligne) });
    },
    async lireAnalyse(id) {
      const r = await appel(`/analyses?id=eq.${encodeURIComponent(id)}&expire_le=gt.${horodatage()}&select=*`);
      const lignes = await r.json();
      return lignes[0] ?? null;
    },
    async supprimerAnalyse(id) {
      const r = await appel(`/analyses?id=eq.${encodeURIComponent(id)}&select=id`, {
        method: "DELETE",
        headers: { Prefer: "return=representation" },
      });
      return (await r.json()).length > 0;
    },
    async purgerExpirees() {
      const r = await appel(`/analyses?expire_le=lte.${horodatage()}&select=id`, {
        method: "DELETE",
        headers: { Prefer: "return=representation" },
      });
      return (await r.json()).length;
    },
    async journaliser(evenement) {
      await appel("/journal", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(evenement) });
    },
  };
}

// Choix par les variables d'environnement : aucune valeur secrète n'est écrite dans le code.
export function creerStockage({ env = process.env, fetch } = {}) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return creerStockageSupabase({ url: env.SUPABASE_URL, cle: env.SUPABASE_SERVICE_ROLE_KEY, fetch });
  }
  return creerStockageMemoire();
}
