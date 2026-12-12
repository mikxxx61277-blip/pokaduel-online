# Reconstruction TEST — dépendances serveur (12 décembre 2026)

Le déploiement Render TEST du 8 décembre (commit bbee4cdb47334f55d93831c5e3da4c4db18d543c) a utilisé Node.js 26.14.0, Yarn 1.22.22, et yarn install sans lockfile initial. Le journal confirme la création d'un lockfile lors du build, mais ne précise pas la version de ws. Le package.json de la branche stable exige Node >=20 et ws ^8.18.0. Aucun lockfile n'était archivé.

La branche de reconstruction ne dessert aucun des deux services Render existants (TEST: security/profile-v33-65; PROD: main). Ne pas fusionner ni déployer cette branche.

Le workflow isolé génère un candidat yarn.lock avec les versions de Node et Yarn observées, vérifie une installation gelée, exécute deux tests serveur à données synthétiques, et un échange WebSocket sur loopback. Il n'utilise aucun secret réel et ne déploie rien. Le fichier candidat ne prouve pas la version historique de ws; cette version reste inconnue jusqu'à obtention du lockfile du build original ou d'une preuve runtime.

Après un résultat positif, archiver le lockfile exact, et réexécuter les mêmes tests à partir du fichier commité. Reconstruction candidate: Node 26.14.0, Yarn 1.22.22, yarn install --frozen-lockfile, node bootstrap.js. Vérifier les dépendances et la sécurité avant un éventuel déploiement indépendant. Le render.yaml historique est volontairement inchangé; il désigne le service de production et ne doit pas être appliqué tel quel pour un nouvel environnement.
