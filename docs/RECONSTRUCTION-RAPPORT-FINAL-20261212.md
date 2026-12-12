# POKADUEL V37.04.04 — rapport de reconstruction indépendante
Date : 12 décembre 2026. Périmètre : TEST reconstruit avec données fictives. Commit exécuté : 916e47b9450d3e8f877d6bdbce5f52bd6aafb682. Arbre Git : 11ef6e48ffd20c52d154d5ddae52abb1ef1d704f. 212 fichiers versionnés, 24 migrations originales.
## Résultats vérifiés
- Essai 49032097510 : 24 migrations rejouées, 23 tables sur 24 ; arrêt sur écart de schéma.
- 49032475093 : complément SQL séparé, inventaire exact 24/24, RLS 24/24, PostgreSQL 17, droits ciblés, aller-retour Vault fictif.
- 49032793687 : deux identités Auth distinctes, login, refresh, mauvais mot de passe, refus REST, contrôle positif service_role.
- 49033128767 : Realtime broadcast public, accusé de réception et heartbeat ; transport historique POKADUEL et salon privé.
- 49033795143 : création Solo idempotente, pseudo unique, XP fictifs, transfert d'appareil et révision obsolète, vies Solo ; duel privé 42 tours, historique et débit terminal unique.
- 49034161099 : duel classé 42 tours, Elo 1016/984, récompenses, XP, équipement, recherche et annulation ; seuil SQL de classement après cinq parties, limite de dix confrontations et enregistrement idempotent.
- 49034525794 : amis, invitations et garde d'appareil, face-à-face filtré, messagerie et anti-spam, forfaits effectifs après 45 secondes par inaction et déconnexion.
- 49034997895 : répétition réussie de la suite intégrée et sonde Edge synthétique avec deux JWT distincts, refus des accès invalides. Fonction privée non publiée.
Contrôle complémentaire hors réseau depuis le ZIP privé archivé : SHA256 index.ts b58e24a8844cabc3764abc12bec72512ade4ccce4204b917ffca070eda01adef, 20/20 scénarios réussis avec Node v22.16.0 et Deno.serve/fetch simulés, dont erreur de lecture du profil en plus des 19 scénarios précédemment décrits. Ce contrôle n'est pas un déploiement Deno.
## Anomalies
1. Table legacy_recovery_v370307 manquante dans les migrations : complément de reconstruction testé, ne pas appliquer à une base qui possède déjà la table.
2. Plafond de récompenses : SQL synthétique constate 5 éligibles sur 6 privées et 10 sur 10 classées. Correction métier à prévoir séparément, sans modification de l'historique ni des récompenses acquises. Périmètre mixte à préciser ; pas de correction dans la branche stable.
3. Restriction de projet : pour les tests authentifiés, seules deux constantes de la copie temporaire du serveur ont été adaptées. Garde d'origine maintenu et appels fetch limités à l'API locale.
## Limites ouvertes
- Restauration réelle de tous les comptes/données, restauration réelle du secret Vault et liaison par la véritable Edge V2 dans Deno restent à démontrer ensemble dans une infrastructure privée.
- Configurations hébergées Auth/OAuth/SMTP, API, groupes de variables et secrets incomplets. Realtime public testé, pas réplication PostgreSQL/canaux privés. Publicités réelles, UI mobile, sécurité exhaustive et haute disponibilité non validées par CI.
- Test de restauration PostgreSQL isolée réalisé séparément avec données sauvegardées ; ne pas assimiler aux essais synthétiques.
- Les dépendances serveur verrouillées constituent un candidat reproductible, pas une preuve de l'exacte version historique de ws.
## Conservation
Stable b7fdd6b90197143152b0723035fe84aeb639ed76 ; TEST bbee4cdb47334f55d93831c5e3da4c4db18d543c ; main 4850dc83045278ef2673f6f8a5fb78872914adc0 vérifiés inchangés. Aucun déploiement ni modification distante de la base. Ne jamais publier les données, clés ou code Edge privé dans le dépôt public.
Conserver le kit AES d'origine et ajouter une archive complémentaire du commit testé et du présent rapport, avec SHA256, sur PC, Honor et My Passport ; ne pas écraser le kit précédent. Les copies physiques ne sont pas confirmées par le présent rapport.
## Reproduction
Workflow .github/workflows/reconstruction-supabase.yml sur branche de reconstruction uniquement ; CLI 3.6.0, Node 26.14.0, Yarn 1.22.22, ws 8.23.2. Aucun accès aux projets hébergés. Consulter les journaux GitHub Actions par les identifiants ci-dessus. Ne pas déployer cette branche.
