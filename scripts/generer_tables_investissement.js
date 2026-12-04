#!/usr/bin/env node
/* Régénère les tableaux de classement du prompt
   prompts/ecosysteme_investissement_complet.md à partir de la source unique
   site/js/investissement-data.js, et vérifie l'ordre (du plus difficile au plus facile).
   Usage : node scripts/generer_tables_investissement.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const dataFile = path.join(root, 'site/js/investissement-data.js');
const promptFile = path.join(root, 'prompts/ecosysteme_investissement_complet.md');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), sandbox);
const D = sandbox.window.KIJ_INVEST;

const total = m => m.s.reduce((a, b) => a + b, 0);
const fr = x => String(x).replace('.', ',');
const levelOf = t => D.niveaux.find(l => t >= l.min);

let prev = Infinity;
D.moyens.forEach((m, i) => {
  if (m.s.length !== 5 || m.s.some(v => v < 0 || v > 2 || v * 2 !== Math.round(v * 2))) {
    throw new Error(`Notes invalides pour « ${m.n} »`);
  }
  const t = total(m);
  if (t > prev) throw new Error(`Ordre invalide au rang ${i + 1} (« ${m.n} ») : ${t} > ${prev}`);
  prev = t;
});

let out = '';
let cur = null;
D.moyens.forEach((m, i) => {
  const t = total(m);
  const l = levelOf(t);
  if (l !== cur) {
    cur = l;
    const n = D.moyens.filter(x => levelOf(total(x)) === l).length;
    out += `\n### Niveau ${l.id} — ${l.nom} (${n} moyens)\n\n` +
      '| # | Moyen | Score | C·S·T·R·X | Ticket indicatif | Liquidité | Couche | Pourquoi ce rang |\n' +
      '|---|---|---|---|---|---|---|---|\n';
  }
  out += `| ${i + 1} | ${m.piege ? '⚠️ ' : ''}**${m.n}** | **${fr(t)}** | ${m.s.map(fr).join('·')} | ${m.ticket} | ${m.liq} | ${m.role} | ${m.why} |\n`;
});

const prompt = fs.readFileSync(promptFile, 'utf8');
const re = /(<!-- TABLES:DEBUT[^\n]*-->)[\s\S]*?(<!-- TABLES:FIN -->)/;
if (!re.test(prompt)) throw new Error('Marqueurs TABLES:DEBUT / TABLES:FIN introuvables dans le prompt');
const next = prompt.replace(re, (_, a, b) => `${a}\n${out.trimEnd()}\n${b}`);
fs.writeFileSync(promptFile, next);
console.log(`${D.moyens.length} moyens écrits dans ${path.relative(root, promptFile)}`);
