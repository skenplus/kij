/* KIJ : ouvre et ferme le menu du téléphone. */
(function () {
  'use strict';
  const bouton = document.querySelector('.hamburger');
  const menu = document.querySelector('.mobile-menu');
  if (!bouton || !menu) return;

  function ouvrir(ouvert) {
    menu.classList.toggle('open', ouvert);
    bouton.setAttribute('aria-expanded', String(ouvert));
  }
  bouton.addEventListener('click', () => ouvrir(!menu.classList.contains('open')));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('open')) { ouvrir(false); bouton.focus(); }
  });
})();
