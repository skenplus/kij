Mission : constituer le noyau de la phase 1 de la plateforme IA multi-agents KIJ.

Une demande d'utilisateur arrive sous forme de texte, éventuellement accompagnée du contenu texte d'un fichier déjà extrait (CV, contrat, rapport, facture, code, tableau). Le noyau doit :
- détecter le type de contenu ;
- corriger la demande (orthographe, grammaire, clarté) ;
- produire un rapport structuré (résumé exécutif et plan d'action) au format de réponse standard KIJ en 12 sections ;
- contrôler la cohérence du rapport et attribuer un niveau de confiance (élevé, moyen ou faible).

Contraintes :
- 3 agents au plus, sous-agents compris dans leur équipe ;
- réutiliser l'agent QA existant s'il convient au contrôle de cohérence ;
- les agents ne travaillent que sur le texte fourni : pas de navigation, pas d'envoi, pas d'écriture de fichiers ;
- aucune analyse clinique ;
- signaler toute donnée personnelle de tiers au lieu de la reproduire.

Livrable : les agents du noyau, testés et inscrits au Registre.
