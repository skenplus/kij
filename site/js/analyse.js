/* ========================================
   KIJ — Page Analyse : envoie un texte ou un fichier à POST /analyze
   et affiche les 12 sections. Tout est rendu en texte (jamais en HTML).
   ======================================== */

(function () {
  'use strict';

  const API_BASE_URL = window.KIJ_CHAT_API_URL || 'https://kij-chat-server.onrender.com';
  const MAX_TEXTE = 10000;
  const TAILLE_MAX = 5 * 1024 * 1024;
  const DELAI_MS = 180000;

  const $ = (id) => document.getElementById(id);
  const form = $('ana-form');
  const zoneTexte = $('ana-texte');
  const champFichier = $('ana-fichier');
  const compteur = $('ana-compteur');
  const statut = $('ana-statut');
  const bouton = $('ana-envoyer');
  const blocResultat = $('ana-resultat');
  const listeSections = $('ana-sections');
  const badge = $('ana-confiance');
  const caseConserver = $('ana-conserver');
  const blocConservation = $('ana-conservation');
  const formRetrouver = $('ana-retrouver');
  const champCode = $('ana-code');
  const statutCode = $('ana-statut-code');

  let derniere = null;
  let dernierCode = null;

  const dateFr = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  async function lireJson(res) {
    return res.json().catch(() => ({}));
  }

  function element(tag, classe, texte) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (texte !== undefined) el.textContent = texte;
    return el;
  }

  // Code remis après une analyse conservée : à noter, car le serveur ne le garde pas.
  function afficherConservation(conservation) {
    if (!blocConservation) return;
    dernierCode = conservation && conservation.code ? conservation.code : null;
    if (!conservation) {
      blocConservation.hidden = true;
      return;
    }
    const enfants = [];
    if (conservation.erreur) {
      enfants.push(element('p', 'ana-statut--erreur', conservation.erreur));
    } else {
      enfants.push(
        element('p', null, `Résultat conservé jusqu'au ${dateFr(conservation.expire_le)}. Votre code :`),
        element('code', 'ana-code-remis', conservation.code),
        element('p', 'ana-aide', 'Notez-le : nous ne le gardons pas et ne pourrons pas le retrouver. Sans lui, personne ne peut lire ce résultat.')
      );
      const actions = element('div', 'ana-actions');
      const copier = element('button', 'btn btn-dark btn-sm', 'Copier le code');
      copier.type = 'button';
      copier.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(conservation.code);
          afficherStatut('Code copié.');
        } catch {
          afficherStatut('Copie impossible : recopiez le code à la main.', true);
        }
      });
      const effacer = element('button', 'btn btn-dark btn-sm', 'Supprimer maintenant');
      effacer.type = 'button';
      effacer.addEventListener('click', () => supprimer(conservation.code, afficherStatut));
      actions.append(copier, effacer);
      enfants.push(actions);
    }
    blocConservation.replaceChildren(...enfants);
    blocConservation.hidden = false;
  }

  async function supprimer(code, signaler) {
    try {
      const res = await fetch(`${API_BASE_URL}/analyses/${encodeURIComponent(code)}`, { method: 'DELETE' });
      if (res.status === 204) {
        signaler('Résultat supprimé du serveur.');
        if (code === dernierCode && blocConservation) {
          blocConservation.replaceChildren(element('p', null, 'Résultat supprimé du serveur. Il reste affiché sur cette page jusqu\'à ce que vous la quittiez.'));
        }
        return;
      }
      const corps = await lireJson(res);
      signaler(corps.erreur || `Erreur ${res.status}.`, true);
    } catch {
      signaler('Impossible de joindre le serveur.', true);
    }
  }

  zoneTexte.addEventListener('input', () => {
    compteur.textContent = `${zoneTexte.value.length.toLocaleString('fr-FR')} / 10 000 caractères`;
  });

  function afficherStatut(message, erreur) {
    statut.textContent = message;
    statut.classList.toggle('ana-statut--erreur', Boolean(erreur));
  }

  function enMarkdown(reponse) {
    const lignes = [`# Analyse KIJ — confiance : ${reponse.confiance}`, ''];
    reponse.sections.forEach((s, i) => lignes.push(`## ${i + 1}. ${s.titre}`, '', s.contenu, ''));
    return lignes.join('\n');
  }

  function telecharger(nom, contenu, type) {
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(new Blob([contenu], { type }));
    lien.download = nom;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
  }

  function afficherResultat(reponse) {
    derniere = reponse;
    badge.textContent = `Confiance : ${reponse.confiance}`;
    badge.className = `ana-confiance ana-confiance--${reponse.confiance === 'élevé' ? 'eleve' : reponse.confiance}`;
    listeSections.replaceChildren(
      ...reponse.sections.map((s) => {
        const item = document.createElement('li');
        item.className = 'ana-section';
        const titre = document.createElement('h3');
        titre.textContent = s.titre;
        const contenu = document.createElement('div');
        contenu.className = 'ana-contenu';
        contenu.textContent = s.contenu;
        item.append(titre, contenu);
        return item;
      })
    );
    blocResultat.hidden = false;
    blocResultat.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const texte = zoneTexte.value.trim();
    const fichier = champFichier.files[0];
    const mode = form.querySelector('input[name="mode"]:checked').value;

    if (!texte && !fichier) return afficherStatut('Collez un texte ou choisissez un fichier.', true);
    if (fichier && fichier.size > TAILLE_MAX) return afficherStatut('Fichier trop volumineux (5 Mo au plus).', true);
    if (!fichier && texte.length > MAX_TEXTE) return afficherStatut('Texte trop long (10 000 caractères au plus).', true);

    let options;
    if (fichier) {
      const donnees = new FormData();
      donnees.append('fichier', fichier);
      donnees.append('mode', mode);
      if (caseConserver && caseConserver.checked) donnees.append('conserver', 'true');
      options = { method: 'POST', body: donnees };
    } else {
      options = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texte, mode, conserver: Boolean(caseConserver && caseConserver.checked) }),
      };
    }

    const controleur = new AbortController();
    const minuterie = setTimeout(() => controleur.abort(), DELAI_MS);
    bouton.disabled = true;
    afficherStatut(
      mode === 'complet'
        ? 'Analyse en cours par quatre agents… jusqu\'à deux minutes (le serveur peut mettre 30 s à se réveiller).'
        : 'Correction en cours… (le serveur peut mettre 30 s à se réveiller).'
    );

    try {
      const res = await fetch(`${API_BASE_URL}/analyze`, { ...options, signal: controleur.signal });
      const corps = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(corps.erreur || `Erreur ${res.status}.`);
      afficherResultat(corps);
      afficherConservation(corps.conservation);
      afficherStatut('Analyse terminée. À relire par un humain avant toute décision.');
    } catch (erreur) {
      afficherStatut(
        erreur.name === 'AbortError'
          ? 'Le serveur met trop de temps à répondre. Réessayez dans un instant.'
          : erreur.message || 'Impossible de joindre le serveur.',
        true
      );
    } finally {
      clearTimeout(minuterie);
      bouton.disabled = false;
    }
  });

  $('ana-copier').addEventListener('click', async () => {
    if (!derniere) return;
    try {
      await navigator.clipboard.writeText(enMarkdown(derniere));
      afficherStatut('Résultat copié en Markdown.');
    } catch {
      afficherStatut('Copie impossible dans ce navigateur : utilisez « Télécharger .md ».', true);
    }
  });
  // Retrouver ou supprimer un résultat conservé, avec son code.
  if (formRetrouver) {
    const signalerCode = (message, erreur) => {
      statutCode.textContent = message;
      statutCode.classList.toggle('ana-statut--erreur', Boolean(erreur));
    };
    const codeSaisi = () => {
      const code = champCode.value.trim();
      if (!/^[A-Za-z0-9_-]{24}$/.test(code)) {
        signalerCode('Le code compte 24 caractères (lettres, chiffres, - et _).', true);
        return null;
      }
      return code;
    };
    formRetrouver.addEventListener('submit', async (event) => {
      event.preventDefault();
      const code = codeSaisi();
      if (!code) return;
      signalerCode('Recherche…');
      try {
        const res = await fetch(`${API_BASE_URL}/analyses/${encodeURIComponent(code)}`);
        const corps = await lireJson(res);
        if (!res.ok) return signalerCode(corps.erreur || `Erreur ${res.status}.`, true);
        afficherResultat(corps);
        afficherConservation(null);
        signalerCode(`Résultat retrouvé. Conservé jusqu'au ${dateFr(corps.expire_le)}.`);
      } catch {
        signalerCode('Impossible de joindre le serveur.', true);
      }
    });
    $('ana-supprimer-code').addEventListener('click', () => {
      const code = codeSaisi();
      if (code) supprimer(code, signalerCode);
    });
  }

  $('ana-md').addEventListener('click', () => derniere && telecharger('analyse-kij.md', enMarkdown(derniere), 'text/markdown'));
  $('ana-json').addEventListener('click', () =>
    derniere && telecharger('analyse-kij.json', JSON.stringify(derniere, null, 2), 'application/json')
  );
})();
