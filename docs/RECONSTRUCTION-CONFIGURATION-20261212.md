# POKADUEL — Référentiel de configuration pour reconstruction TEST
Date de relevé : 12 décembre 2026.

## Périmètre et garde-fous
Cette branche est un dossier de reconstruction, pas une branche de déploiement. Ne pas fusionner dans main, ne pas appliquer le render.yaml historique, ne pas relier un environnement de secours à une base existante. Toute restauration doit viser un environnement jetable identifié séparément. Aucune clé, donnée utilisateur, valeur Vault ou configuration privée n'est incluse ici. Le dossier privé de sauvegarde est conservé séparément.

## Références Git
- Client stable TEST : stable/v37.04.04, b7fdd6b90197143152b0723035fe84aeb639ed76.
- Serveur TEST déployé : security/profile-v33-65, bbee4cdb47334f55d93831c5e3da4c4db18d543c (8 décembre 2026).
- Reconstruction : reconstruction-v37-04-04-20261212. Les 24 migrations archivées ont été comparées à l'historique TEST; leur rejeu complet reste à tester.
- Le serveur et le client ont des cycles de version distincts.

## Candidat de reconstruction serveur
Node 26.14.0, Yarn 1.22.22, ws 8.23.2 via yarn.lock. Version historique de ws inconnue. Utiliser yarn install --frozen-lockfile --ignore-scripts pour les tests, puis node bootstrap.js pour le démarrage isolé. Le lockfile a été validé deux fois : workflows 49027046842 et 49027182339; SHA256 3d1c85086910be551a77ad29c72d70fb476da2fc273d83a9ace18296505a830c.
Tests synthétiques et WebSocket loopback : succès. Ne pas interpréter ce résultat comme un test d'intégration Supabase complet.

## Modèle de configuration
Variables nécessaires : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY. Les valeurs doivent correspondre exclusivement au nouveau projet isolé. La clé serveur n'est jamais destinée au client. PORT est fourni par la plateforme ou défini localement. POKADUEL_AD_MIN_VIEW_MS et POKADUEL_ECONOMY_SECRET sont lus par le code; aucune valeur réelle n'est stockée ici. Pour un nouvel environnement, définir explicitement un secret d'économie indépendant, ne pas utiliser de valeur de développement ni une clé d'un projet existant. Vérifier la compatibilité des données et signatures avant toute rotation de secret. Ne jamais copier les identifiants de production dans un test.

Render utilise yarn install et node bootstrap.js dans les services observés; le render.yaml historique utilise npm install et npm start. Le fichier historique déclare /health, mais le contrôle de santé Render n'est pas configuré dans les services observés. Pour un environnement neuf, configurer et tester /health, avec autoDeploy désactivé et des ressources distinctes. Ne jamais appliquer le blueprint historique directement.

## Supabase TEST
PostgreSQL 17.12. Préserver les extensions, les rôles, les propriétaires, les ACL, les politiques et les schémas privés; ne pas confondre restauration SQL et reconstruction des services gérés. Les 24 migrations sont dans supabase/migrations. L'archive privée du code Edge et l'archive privée Vault sont nécessaires en complément du dump. Les paramètres Auth (fournisseurs, redirections, SMTP, durée des jetons, MFA), réglages Data API (schémas exposés et autorisations), paramètres spécifiques Realtime/Storage et éventuels secrets Edge doivent être vérifiés au tableau de bord; ils ne sont pas attestés par ce relevé. Créer de nouvelles clés d'API pour le nouvel environnement, et adapter les restrictions de projet dans une copie de travail de la fonction Edge, jamais dans l'original archivé. Réintroduire les secrets requis par canal sécurisé sans affichage ou journalisation.

## Critères d'acceptation
Vérifier la cible et l'absence de lien vers les projets existants avant toute écriture. Tester le rejeu, la restauration de données, les ACL/RLS, Auth, la fonction Edge, Vault, l'API, les vies, l'Elo, les récompenses, les invitations et les historiques; vérifier les écritures et les refus d'accès avec des comptes fictifs. Tester le démarrage et le trafic WebSocket de bout en bout. Ne pas déclarer la restauration intégrale validée tant que ces tests n'ont pas réussi. Ce document est un relevé de configuration et un cadre de reconstruction, pas une procédure de déploiement automatique.
