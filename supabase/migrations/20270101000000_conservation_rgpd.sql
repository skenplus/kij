-- KIJ, palier 3 : résultats conservés avec accord et journal d'exécution.
-- À exécuter une fois dans le projet Supabase (éditeur SQL, ou `supabase db push`).
--
-- Protection des données :
--   * le serveur chiffre chaque résultat (AES-256-GCM) avec une clé tirée du code remis à la personne ;
--     la base ne reçoit ni ce code (seulement son empreinte SHA-256) ni le texte en clair ;
--   * accord daté et versionné (consentement_le, mention_version) ;
--   * durée limitée : expire_le, au plus 90 jours après la création ;
--   * suppression à tout moment par la personne (DELETE /analyses/:code) ;
--   * RLS activée sans aucune politique : seule la clé service_role du serveur y accède,
--     jamais les clés anon ou authenticated.

create table if not exists public.analyses (
  id               text primary key check (id ~ '^[0-9a-f]{64}$'),
  contenu_chiffre  text not null,
  iv               text not null,
  tag              text not null,
  confiance        text not null check (confiance in ('élevé', 'moyen', 'faible')),
  type_contenu     text,
  mode             text not null check (mode in ('complet', 'correction')),
  consentement_le  timestamptz not null,
  mention_version  text not null,
  cree_le          timestamptz not null default now(),
  expire_le        timestamptz not null,
  constraint analyses_duree check (expire_le > cree_le and expire_le <= cree_le + interval '90 days')
);

create index if not exists analyses_expire_le_idx on public.analyses (expire_le);
alter table public.analyses enable row level security;

comment on table public.analyses is
  'Résultats d''analyse conservés avec l''accord de la personne, chiffrés avec une clé tirée de son code. Sans le code, illisibles.';

-- Journal d'exécution : aucun texte, aucun nom de fichier, aucune adresse IP.
create table if not exists public.journal (
  id            bigint generated always as identity primary key,
  cree_le       timestamptz not null default now(),
  evenement     text not null check (evenement in ('analyse', 'suppression')),
  mode          text,
  genre         text,
  type_contenu  text,
  confiance     text,
  conserve      boolean,
  duree_ms      integer,
  statut        integer
);

create index if not exists journal_cree_le_idx on public.journal (cree_le);
alter table public.journal enable row level security;

-- Purge : résultats expirés, et journal de plus de 13 mois.
-- Le serveur purge déjà les résultats expirés à chaque nouvelle conservation.
create or replace function public.purger_donnees_expirees()
returns table (analyses_supprimees integer, journal_supprime integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  n_analyses integer;
  n_journal integer;
begin
  delete from public.analyses where expire_le <= now();
  get diagnostics n_analyses = row_count;
  delete from public.journal where cree_le < now() - interval '13 months';
  get diagnostics n_journal = row_count;
  return query select n_analyses, n_journal;
end;
$$;

revoke all on function public.purger_donnees_expirees() from public, anon, authenticated;

-- Purge quotidienne automatique (extension pg_cron) : c'est un déclenchement automatique,
-- à activer seulement avec l'accord de l'utilisateur, en retirant les deux tirets :
-- select cron.schedule('kij-purge-quotidienne', '17 3 * * *', 'select public.purger_donnees_expirees()');
