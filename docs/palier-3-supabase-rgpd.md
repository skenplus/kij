# Palier 3 — Stockage et RGPD

État au 2027-01-01 : **prêt, pas encore branché** (aucun compte Supabase créé).

## Ce qui est fait

| Élément | Où | Preuve |
|---|---|---|
| Conservation avec accord (case à cocher), code de 24 caractères remis à la personne | `server/src/lib/conservation.js`, page Analyse | tests `server/test/conservation.test.js` (N3) |
| Chiffrement AES-256-GCM, clé tirée du code ; la base ne voit que l'empreinte du code | `server/src/lib/coffre.js` | tests (N3) |
| Relire / supprimer avec le code : `GET` et `DELETE /analyses/:code` | `server/src/app.js` | tests (N3), parcours complet dans Chromium avec un serveur local (N3) |
| Durée limitée (30 jours par défaut, 90 au plus), purge des résultats expirés | `conservation.js`, `stockage.js`, fonction SQL | tests (N3), PostgreSQL 16 local (N3) |
| Journal d'exécution sans texte, sans nom de fichier, sans adresse IP | `app.js`, table `journal` | tests (N3) |
| Schéma Supabase : RLS activée sans politique, contraintes de format et de durée | `supabase/migrations/20270101000000_conservation_rgpd.sql` | exécuté deux fois sur PostgreSQL 16 ; contraintes et droits vérifiés (N3) |
| Repli en mémoire quand Supabase n'est pas configuré | `stockage.js` | tests (N3) |

## Brancher Supabase (à faire par l'utilisateur)

1. Créer un projet sur supabase.com (région UE conseillée pour le RGPD).
2. Éditeur SQL : coller et exécuter `supabase/migrations/20270101000000_conservation_rgpd.sql`.
3. Dans Render (service `kij-chat-server`, onglet Environment), ajouter :
   - `SUPABASE_URL` = `https://<projet>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` = la clé `service_role` (Settings → API). Elle ne doit jamais aller dans le site ni dans le dépôt.
4. Redéployer. Le journal Render doit afficher « stockage : Supabase ».
5. Vérification : une analyse avec la case cochée, puis relecture et suppression avec le code.

## Ce qui attend un accord

- **Purge quotidienne automatique** (`pg_cron`, ligne commentée dans la migration) : c'est un déclenchement automatique.
- **Mention d'information** sur la page « Éthique et vie privée » du site : finalité, durée, droits (accès, effacement), contact. À relire par l'utilisateur avant la mise en ligne de la case à cocher.
- **Registre des traitements** (RGPD, article 30) : une ligne « Conservation des résultats d'analyse ».

## Limites

- Sans Supabase, les résultats conservés sont perdus à chaque redémarrage du serveur gratuit (mise en veille après 15 minutes d'inactivité).
- Un code perdu ne peut pas être retrouvé : c'est voulu (personne d'autre ne peut lire le résultat).
- Les noms et les adresses postales ne sont pas masqués avant l'envoi à Claude (masquage par motifs).
