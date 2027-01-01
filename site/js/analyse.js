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

  let derniere = null;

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
      options = { method: 'POST', body: donnees };
    } else {
      options = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texte, mode }),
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
  $('ana-md').addEventListener('click', () => derniere && telecharger('analyse-kij.md', enMarkdown(derniere), 'text/markdown'));
  $('ana-json').addEventListener('click', () =>
    derniere && telecharger('analyse-kij.json', JSON.stringify(derniere, null, 2), 'application/json')
  );
})();
