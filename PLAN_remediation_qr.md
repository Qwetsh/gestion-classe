# Plan — QR code personnel sur la fiche de correction, correction mobile et exercices de remédiation

Version 2 (03/12/2026), validée par Thomas le jour même, corrigée après une relecture sévère faite par un relecteur indépendant qui a confronté la version 1 au code. Revérifiée dans le code le 03/12/2026 au début du lot 1 : les écarts trouvés sont corrigés ci-dessous et résumés au § 11. Demande de Thomas du 03/12/2026. Ce plan ne code rien : le code se fera dans l'atelier code (dépôt `Gestion classe`), le contenu ici.

## 1. Ce que Thomas veut

Sur chaque fiche de correction imprimée par le site, un QR code propre à l'élève. En le scannant, l'élève trouve sur son téléphone :

1. la correction faite en classe, en version téléphone ;
2. des exercices de remédiation choisis selon ses difficultés. On ne fait pas un exercice par élève : on fait des exercices par « souci » (une difficulté précise), et chaque élève reçoit les soucis qui le concernent. Chaque exercice dit quelle compétence il entraîne ;
3. un accès à sa rubrique « évaluations ».

Le tout doit être automatisé pour les grosses évaluations de 3e, et rester possible pour les autres classes.

## 2. Ce qui existe déjà (vérifié dans le code le 03/12/2026)

| Besoin | Existant | Manque |
|---|---|---|
| Fiche imprimée par le site | `lib/correctionsPdf.ts` (`buildCorrectionsPdf`, `drawSheet`), fenêtre `ExportCorrectionsDialog.tsx`. Une ou deux fiches par page selon la place. Le Word du site fait une fiche par page, sans image. Réimpression d'un seul élève depuis `CopyViewer.tsx` et `StudentGradeModal.tsx`, sans passer par la fenêtre. | Aucun QR code sur la fiche. |
| Fabriquer un QR | `qrModules` dans `lib/mobileVersion.ts`. L'adresse actuelle fait 62 caractères, le maximum du QR utilisé (version 4). | — |
| Espace élève | `/eleve`, code à 6 chiffres. Notes › Évaluations : note, détail par question, sujet et corrigé en PDF. Niveaux d'ouverture : rien n'est listé si l'onglet Notes n'est pas ouvert à la classe (`class_student_tabs.show_grades`, sauf pour l'élève témoin) ; l'éval est listée si elle est publiée ; la note se voit si elle est validée ; le corrigé seulement si les corrections ne sont pas retenues (`corrections_withheld`, prévu pour les rattrapages), même si la note est encore en brouillon ; le commentaire et le détail si les deux à la fois. Le radar a été retiré exprès sur téléphone. | Pas de lien direct vers une éval. |
| Lien personnel | Les cartes QR des élèves, qui contiennent le code secret en clair. Le dépôt de copies utilise mieux : jeton après le `#` de l'adresse, et seule son empreinte est gardée en base. | Pas de lien limité à une éval. |
| Correction mobile | Version mobile d'un document (`/d/<jeton>`). Règle écrite du 25/11/2026 : jamais de QR sur une correction ni une évaluation ; le serveur refuse de servir une correction par QR, et refuse le dépôt d'une page « sur mesure » pour une correction. Le lien de partage collé dans Pronote (`board_share_links`, 092), lui, peut servir une correction ou une évaluation depuis le 27/11/2026 : c'est le chemin du lot 0. Les règles (`version-mobile/rules.ts`) connaissent donc deux sortes de liens, `qr` et `share` ; la sorte « éval » du lot 5 sera la troisième. Les écrans du tableau ne sortent jamais automatiquement. L'éval connaît déjà son cours de correction (`written_assessments.library_correction_board_id`, migration 095). | Rien qui serve la correction à l'élève derrière les verrous de l'éval. |
| Exercices | Aucun moteur d'exercices côté élève. | Tout : format, lecteur, banque, suivi. |
| Difficultés de l'élève | `assessment_grades.details` : points et commentaire par question, niveau par compétence. Attention : chaque renvoi de notes remplace `details` en entier et repasse la note en brouillon. | Aucune règle « difficulté → exercice ». |
| Fin d'année | Seuls les scans de copies sont purgés (30 jours après publication). Les notes ne le sont pas. | Rien pour faire expirer un lien. |

## 3. Ce que la relecture sévère a changé

| Défaut de la version 1 | Correction dans cette version |
|---|---|
| Le « lot 0 » mettait les exercices, donc de fait le corrigé, derrière un QR commun sans verrou : contraire à la règle du 25/11. | Le lot 0 est sur papier et par lien de partage donné dans Pronote après les rattrapages. Aucun QR. |
| Les soucis de l'élève étaient rangés dans `details` : effacés à chaque renvoi de notes, et un renvoi après impression aurait rendu tous les QR « pas disponible ». | Les soucis ont leur propre table, envoyée par un chemin qui ne touche ni la note ni la validation. |
| Jeton dans le chemin de l'adresse et stocké en clair : il aurait été journalisé chez l'hébergeur et lisible dans les sauvegardes. | Jeton après le `#` (jamais envoyé dans une adresse), calculé par le serveur, seule son empreinte est gardée. La réimpression redonne le même QR. |
| « Une fiche photographiée ne donne rien de plus que la feuille » était faux : la page est vivante, et n'importe qui pouvait y écrire des résultats. | La page du QR ne montre pas la note, est en lecture seule, et expire. Le suivi ne s'enregistre que si l'élève entre son code. |
| « Une seule fonction pour les verrous » obligeait à réécrire une fonction sensible déjà réécrite six fois. | On n'y touche pas. Fonction neuve à trois niveaux, avec un test qui prouve qu'elle rend la même chose que l'existant. |
| La correction mobile était impossible telle que décrite (refus du dépôt, écrans jamais exportés, colonne en double). | Réutilisation de la colonne 095, nouvelle sorte de lien « éval » réservée à ce chemin, page du tableau écrite sur mesure. Lot repoussé après la décision sur la règle. |
| Versions de sujet et sujets adaptés ignorés. | Une définition par version de sujet ; la règle de secours ne s'applique que si la version correspond. |
| Impression : QR trop gros (bascule silencieuse à une fiche par page), adresse trop longue, réimpression individuelle sans QR, « couper les liens » livré après l'impression. | QR de 17 mm, jeton de 20 caractères, un seul chemin d'export, coupure et expiration livrées avec le QR, avertissement si la mise en page change. |
| Lot « page élève » trop gros ; 7 types d'exercices d'un coup. | Trois types d'abord, les autres ensuite. |
| Téléphone en classe supposé permis ; rien pour l'élève sans téléphone ; QCM présentés comme un entraînement à la rédaction. | Usage à la maison ou en salle informatique ; version papier toujours disponible ; la rédaction se fait sur le cahier, avec un modèle et sans score. |

## 4. Le principe retenu

### 4.1 Les « soucis »

Un souci est une difficulté précise et nommée, reliée à une compétence du barème de l'éval. Exemple pour le devoir commun, avec la part des 132 copies sous la moitié des points à la question concernée :

| Clé | Souci | Compétence | Question | Part |
|---|---|---|---|---|
| `ganglions` | Expliquer pourquoi les ganglions gonflent | Restituer mes connaissances | Q4 | 84 % |
| `deux-reactions` | Deux réactions : qui agit, vite ou lentement, spécifique ou non | Exploiter des documents | Q8 | 65 % |
| `anticorps` | Lire des anticorps : je vois, je sais, donc | Exploiter des documents | Q7 | 60 % |
| `microbiote` | Le microbiote et l'effet barrière | Exploiter des documents | Q3, Q9 | 46 % |
| `corriger-faux` | Corriger une affirmation fausse | Restituer mes connaissances | Q1 | 43 % |
| `synthese` | Rédiger une synthèse complète, dans le temps | Rédiger une explication | Q10 | 37 % |
| `phagocytose` | Les quatre étapes de la phagocytose | Restituer mes connaissances | Q2 | 36 % |
| `origine` | Origine des bactéries ou multiplication ? | Exploiter des documents | Q6 b | 33 % |
| `comparer` | Comparer avec des valeurs | Exploiter des documents | Q5, Q6 a, Q8 | transversal |

Règles :
- 6 à 9 soucis par éval, 3 exercices courts par souci au départ (une vingtaine d'exercices à relire, pas cinquante). Les soucis transversaux (comparer, je vois / je sais / donc, synthèse) forment une banque réutilisée d'une éval à l'autre.
- Chaque élève reçoit **3 soucis au plus**, par ordre de priorité. On écrit « Tes priorités », jamais « tes difficultés ».
- Tout élève reçoit quelque chose : celui qui n'a pas de difficulté a « Pour aller plus loin ». Le QR ne désigne donc personne.
- Tous les exercices restent ouverts à tous.
- En tête de chaque souci : « Tu as perdu des points à la question 7. Ces exercices t'entraînent à la compétence Exploiter des documents : lire des anticorps en trois temps. »
- Jamais d'aménagement (PAP, PPRE, PAI) dans un souci.

### 4.2 Qui attribue les soucis

Claude, pendant la correction, parce que le souci dépend du type d'erreur et pas seulement des points. Pour le devoir commun, déjà corrigé, l'attribution se fait à partir des points et des commentaires écrits pendant la correction : c'est moins fin qu'en relisant les copies, et le plan le dit à Thomas au lieu de le cacher.

Thomas voit, avant d'ouvrir aux élèves, un résumé par souci (combien d'élèves, lesquels) et peut retoucher la liste d'un élève.

Filet de sécurité : pour un élève sans liste (copie corrigée par le bouton « Corriger », rattrapage), l'app applique une règle simple par souci (« question au libellé X sous la moitié des points »), seulement si la version du sujet est celle de la définition. Sinon, pas de priorités : tous les exercices, sans tri. Ce filet n'était rattaché à aucun lot : il est proposé au lot 4. Jusque-là, un élève sans liste a tous les exercices, sans tri.

### 4.3 Les exercices

Autocorrigés dans le téléphone, une explication à chaque réponse, pas de note.

| Lot | Types |
|---|---|
| Premier | `qcm`, `vrai_faux` (avec choix de la bonne correction), `ordre` |
| Second | `trous` (banque de mots), `tri` (ranger dans « je vois », « je sais », « donc »), `construire` (assembler une comparaison) |
| À part | `modele` : l'élève rédige sur son cahier, puis compare à un modèle avec une liste de points à cocher. Pas de score, seulement « fait ». C'est le seul type honnête pour la compétence « Rédiger ». |

Aucun texte libre n'est envoyé au serveur.

### 4.4 Le QR code

- Il n'ouvre qu'une page, celle de cette éval pour cet élève : « Ma correction » et « Mes priorités ». **Cette page ne montre pas la note** (elle est sur la feuille) et rien ne peut y être modifié. Un bouton « Voir ma note et mon détail » mène à `/eleve`, qui demande le code.
- Il ne contourne aucun verrou : éval non publiée ou corrections retenues (rattrapages en cours) → « pas encore disponible ».
- Il expire (60 jours par défaut, réglable), et Thomas peut couper tous les liens d'une éval d'un clic. Après expiration : « Ce lien n'est plus valable, passe par ton espace élève. »
- Le suivi (exercice fait, meilleur score) ne s'enregistrait d'abord que si l'élève avait entré son code. **Changé le 14/12/2026 (Thomas : bonus d'entraînement)** : le QR étant personnel, le jeton suffit à savoir de quel élève il s'agit, et chaque exercice terminé sur la page du QR part au serveur. Jamais une réponse, seulement le fait et le meilleur score. La page le dit à l'élève (« Ton professeur voit les exercices que tu termines ici, pas tes réponses »). Le risque est celui d'un devoir maison (un autre peut faire les exercices avec la feuille) : le bonus récompense l'effort, pas le score.
- Les mêmes blocs sont dans `/eleve` › Notes › Évaluations, pour l'élève qui n'a plus sa feuille ou pas de téléphone (ordinateur du CDI, de la maison).

### 4.5 La règle du 25/11 doit être modifiée par Thomas

« Jamais de QR sur une correction ni une évaluation » protège contre un corrigé accessible par un lien avant l'heure. Ce plan crée une exception écrite : un QR personnel sur la fiche de correction rendue, qui ne donne le corrigé qu'après publication et une fois les corrections libérées. Sans l'accord de Thomas sur cette exception, les lots 3 et 5 ne se font pas. La règle des QR « version couleur » ne change pas.

### 4.6 La correction mobile

Deux étages, dans cet ordre :
1. le texte du cours de correction de la classe (le corrigé imprimable, déjà écrit pour le devoir commun), mis en page automatiquement pour le téléphone ;
2. une page sur mesure écrite par Claude à partir de la même source que le tableau, avec les animations. Les écrans du tableau ne sortent jamais tels quels.

Toujours servie par le chemin de l'éval, derrière ses verrous, jamais par un QR « version couleur ».

## 5. Modèle de données (atelier code)

Aucune fonction ni table existante n'est modifiée au premier lot. Migration `108_remediation_qr.sql` (106 et 107 sont pris par deux branches non fusionnées).

1. `assessment_student_links` : `id`, `user_id`, `assessment_id`, `student_id`, `token_hash` (SHA-256), `generation`, `expires_at`, `created_at`. Le jeton (20 caractères) est calculé par le serveur à partir d'un secret, de l'éval, de l'élève et de la génération : la réimpression redonne le même. « Couper les liens » augmente la génération et supprime les lignes. Comme les lignes disparaissent, la génération est gardée dans une petite table à part, `assessment_link_generations` (`assessment_id`, `user_id`, `generation`). La réimpression garde le même jeton et repousse l'expiration s'il le faut, sans jamais l'avancer.
2. `remediation_sets` : `id`, `user_id`, `series_id` ou `assessment_id` (contrainte : un seul des deux ; la définition d'une éval l'emporte sur celle de sa série), `subject_version`, `definition` jsonb (`v: 1`), `open_to_students`.
3. `remediation_assignments` : `user_id`, `assessment_id`, `student_id`, `soucis` (liste ordonnée, 3 au plus), `source` (`claude`, `regle`, `prof`), `updated_at`. Hors de `details` : un renvoi de notes ne l'efface pas, et son envoi ne touche pas la validation.
4. `remediation_progress` : `assessment_id`, `student_id`, `user_id` (le professeur de l'éval, comme le demande le § 7), `exercise_id`, `done`, `best_score` (de 0 à 1), `updated_at`. Écrite seulement par la fonction serveur : depuis la page du QR (jeton, depuis le 14/12/2026), plus tard par le chemin du code élève. Pas de réponse, pas d'historique horaire.
5. `training_bonuses` (migration 112, 14/12/2026) : `assessment_id`, `student_id`, `user_id`, `points` (0 à 20), `source` (`auto` : écrit par `eval-eleve` à chaque exercice terminé ; `manuel` : changé par le professeur dans le carnet, la fonction serveur n'y touche plus), `updated_at`. Bonus d'entraînement : 0,5 par priorité dont tous les exercices de la page sont réussis, 1,5 au plus (d'abord « faits, quel que soit le score » ; changé le 14/12/2026 après relecture sévère : un QCM comptait dès le premier clic, juste ou faux, donc +0,5 en trois clics. Désormais un exercice compte quand il est réussi, essais illimités ; après une erreur le QCM donne l'explication sans montrer la bonne réponse ; un modèle compte dès que l'élève a comparé. Le score reste déclaré par la page : un envoi fabriqué à la main n'est pas empêché, risque accepté) ; s'ajoute à la note dans les moyennes (20 au plus), jamais dans les statistiques de l'éval. `get_student_grades` le rend avec la note validée.
6. Réutilisation de `written_assessments.library_correction_board_id` (095). Pas de nouvelle colonne.
7. Évals et élèves supprimés (`is_deleted`) : le lien ne répond plus.

Fonction SQL neuve `_assessment_release(assessment, élève)` : rend quatre booléens (listée, note visible, corrections visibles, détail visible ; les deux du milieu ne s'emboîtent pas), avec la même logique que `get_student_grades` (093), `get_student_work_correction` (064) et `student-doc`. Un test compare les deux sur des cas fixes. Comme aujourd'hui, un élève qui a changé de classe perd l'accès : comportement gardé, écrit dans la doc.

Fonction Edge `eval-eleve` (clé de service, secret `EVAL_ELEVE_SECRET`) : `links` (professeur connecté : crée et rend les jetons pour l'export), `revoke` (professeur connecté : « Couper les liens »), `get` (jeton : prénom, nom de l'éval, priorités, exercices, présence d'une correction ; lecture seule), puis au lot 5 `correction` (jeton : page mobile). `get` n'a que deux réponses hors page ouverte : « plus valable », identique pour un jeton inconnu, mal formé, expiré, d'une ancienne génération, une éval ou un élève supprimé, un élève changé de classe ; et « pas encore disponible » pour un lien valable dont l'éval n'est pas publiée, dont l'onglet Notes est fermé ou dont les corrections sont retenues (le § 4.4 demande ces deux messages ; distinguer le second n'apprend rien à qui n'a pas déjà la feuille de l'élève). La page s'ouvre dès que les corrections sont libérées, même si la note est repassée en brouillon (renvoi après impression). Les opérations sur la base sont des fonctions SQL internes (`_eval_links_issue`, `_eval_links_store`, `_eval_links_revoke`, `_eval_link_get`), fermées à tout autre que la clé de service.

Pour `/eleve` : deux RPC sur le modèle exact de `get_student_grades` (mêmes paramètres, `VOLATILE`, porte anti-essais) : lire les exercices, enregistrer une progression.

## 6. Les lots

### Lot 0 — Contenu, sans code et sans QR (atelier contenu, possible cette semaine)
**Fait le 03/12/2026** : `remediation.json`, priorités des 132 élèves, livret et sa correction dans la bibliothèque, bandelettes par classe. Reste à Thomas : lire les exercices, imprimer, partager le lien après les rattrapages.
- Écrire `remediation.json` du devoir commun : les soucis, 3 exercices chacun, les corrigés. Validation de Thomas.
- Attribuer les priorités aux élèves à partir des corrections déjà écrites. Résumé par souci pour Thomas.
- Produire un cours « Devoir commun — Je m'entraîne » (une page par souci, corrigés à la fin) : imprimable, et partageable par lien dans Pronote une fois les rattrapages faits.
- Imprimer une bandelette par élève : « Tes priorités : 1… 2… 3… ».
- Ce lot sert trois fois : les élèves ont quelque chose tout de suite ; le contenu est testé avant le code ; la version papier reste la solution pour l'élève sans téléphone.

### Lot 1 — Base de données et fonction Edge
**Écrit le 03/12/2026, testé dans une base en mémoire ; migration 108 appliquée et `eval-eleve` déployée en production le 03/12/2026 avec l'accord de Thomas ; PR #236 fusionnée le 03/12/2026** (voir § 11).
Les quatre tables, `_assessment_release`, `eval-eleve`. Rien d'existant n'est modifié. Tests : chaque niveau de verrou ; jeton inconnu, expiré, d'une ancienne génération → même réponse neutre ; un professeur ne voit pas les liens d'un autre ; non-divergence avec `get_student_grades`.

### Lot 2 — La page du QR et le lecteur, trois types
Route `/e#<jeton>`, en lecture seule : « Mes priorités », « Tous les exercices », `qcm`, `vrai_faux`, `ordre`, `modele`. Progression gardée dans le téléphone. Test : parcours complet sur un téléphone avec un élève de test ; page sans note ; rien n'est écrit en base.
**Écrit le 03/12/2026 sur une branche, pas encore en ligne.** Le titre de section est « Tes priorités » (la règle du § 3, pas « Mes »). Les exercices des autres types (`trous`, `tri`, `construire`) sont comptés et renvoyés au livret papier jusqu'au lot 4. Essayé dans un navigateur en taille téléphone, avec la réponse de la fonction simulée à partir de l'exemple anonyme des tests ; pas encore essayé avec un vrai lien ni sur un vrai téléphone.

### Lot 3 — Le QR sur la fiche (après accord sur la règle, § 4.5)
- Case « QR code personnel » dans `ExportCorrectionsDialog`, et le même chemin pour la réimpression d'un seul élève.
- QR de 17 mm et ligne « Tes priorités » dans `drawSheet`. Si l'ajout fait passer de deux fiches à une par page, la fenêtre l'annonce avant l'export (nombre de pages).
- Expiration et bouton « Couper les liens » livrés dans ce lot.
- Le Word du site : pas de QR au premier jet, une mention « QR disponible sur le PDF ».
- Si la création des jetons échoue (hors ligne), export sans QR, et l'app le dit.
Tests : une et deux fiches par page ; lecture du QR après photocopie ; réimpression = même QR ; coupure effective.
**Écrit le 03/12/2026 sur une branche, pas encore en ligne.** Case « QR code personnel sur chaque fiche » (retenue d'un export à l'autre), durée de 30 à 365 jours, nombre de pages annoncé avec et sans QR, liens déjà actifs et « Couper les liens » dans la même fenêtre. La réimpression d'un seul élève remet le QR si l'éval a des liens valables. La ligne « Tes priorités » s'imprime dès qu'un élève a une liste en base, que les exercices soient ouverts ou non ; tant que le lot 7 n'a rien envoyé, elle n'apparaît pas. Le Word le dit dans la fenêtre (« il n'existe que sur le PDF »), rien sur la fiche. Essai du 03/12/2026 : QR relu dans un PDF rendu à 150, 100 et 72 points par pouce ; puis, avec la session de Thomas, lien créé par `eval-eleve` (`links`) pour un élève du devoir commun de 3A, redemandé (même jeton, expiration repoussée), mis dans un PDF, QR relu, page /e ouverte sur le site publié (prénom, pas de note), lien coupé par `revoke` (« plus valable »), lignes effacées. Pas encore essayés : la fenêtre avec de vraies données, un vrai téléphone, une vraie photocopie.

### Lot 4 — L'espace élève et le suivi
Les mêmes blocs dans `/eleve` › Notes › Évaluations. Enregistrement de la progression par le code (depuis la page du QR, elle s'enregistre déjà par le jeton : écrit le 14/12/2026, appel `progress` de `eval-eleve`). Types `trous`, `tri`, `construire`. Filet de sécurité du § 4.2 (règle par souci pour un élève sans liste). Depuis la page du QR, « Entre ton code pour que ton professeur voie ton travail ». Test : progression visible côté professeur seulement après saisie du code.

### Lot 5 — La correction mobile (après accord sur la règle)
Sorte de lien « éval » dans les règles de `version-mobile` ; dépôt d'une page sur mesure autorisé pour un cours de correction, servie uniquement par `eval-eleve`. Étage 1 (texte automatique) puis étage 2 (page sur mesure avec animations). Tests : corrections retenues → rien ; le QR « version couleur » refuse toujours une correction.
**Étage 1 écrit le 14/12/2026.** Rubrique « Ma correction » sur la page /e, fermée par défaut, présente seulement si l'éval a un cours de correction ; le document n'est demandé qu'à l'ouverture (`eval-eleve`, action `correction`). Le serveur relit les verrous de `get` à chaque appel, lit le cours rattaché à l'éval (même propriétaire), le passe par les règles du QR (`mobileDoc(doc, 'qr')` : ni encarts, ni zones d'écriture, ni pointillés, ni notes du professeur, ni « Attendu » de notation) et signe ses images pour 6 heures. Pas de troisième sorte de lien dans `version-mobile` : la sorte `qr` retire déjà tout ce qu'il faut, et le QR « version couleur » refuse toujours une correction (rien n'y a changé). Essai du 14/12/2026 sur la base réelle : lien temporaire pour un élève de 3A, réponse complète pour le devoir commun (une image signée, pointillés retirés), jeton inconnu → « plus valable », lien effacé. Étage 2 (page sur mesure) : pas commencé, à valider avec Thomas.

### Lot 6 — Le panneau du professeur
Dans la page de l'éval : soucis et nombre d'élèves, retouche des priorités d'un élève, qui a fait quoi, aperçu « voir comme l'élève », interrupteur d'ouverture. (La coupure des liens est déjà au lot 3.)

### Lot 7 — L'automatisation (Correcteur, skills, et un peu de code d'app)
**Part papier faite le 03/12/2026**, sans attendre les lots 1 à 6 : skill `corriger` § 8 (familles d'erreurs → `remediation.json` → validation → priorités), règle des clés jamais renommées, scripts `attribuer_soucis.py` (avec contrôle contre le barème), `generer_livret.py` (toute évaluation, vérifié identique au livret du devoir commun), `generer_bandelettes.py`, format décrit dans `references/formats.md`, tests. Restent, après les lots d'app : `push_grades.py --remediation`, le bouton « Corriger », les skills `tableau-seance` et `version-mobile`.
- Skill `corriger` : après l'harmonisation, étape « familles d'erreurs » (l'export anonyme « pour des remédiations » du site peut servir de matière, sans noms) → `remediation.json` → validation de Thomas → priorités par élève.
- Éval passée par plusieurs classes, une session par classe : les clés des soucis ne sont jamais renommées ; une classe suivante peut ajouter un souci, pas en retirer.
- `push_grades.py --remediation` : envoie la définition et les priorités, sans toucher aux notes.
- Bouton « Corriger » de l'app : son schéma de sortie est strict, y ajouter les priorités est du code d'app, à chiffrer dans ce lot.
- Skill `corriger` : les fiches avec QR s'impriment depuis le site (le Word du Correcteur n'aura pas de QR).
- Skills `tableau-seance` et `version-mobile` : la page mobile de la correction sort de la même source que le tableau.

### Lot 8 — Bilan et ouverture
Après la première éval complète : usage réel, ce qui a gêné. Ouverture aux 4e et 5e : rien ne les exclut, seule la banque d'exercices est à écrire.

## 7. Sécurité et données personnelles (élèves mineurs)

- Jeton de 20 caractères, jamais dans une adresse envoyée au serveur ni dans un journal, jamais stocké en clair.
- La page du QR ne montre ni note ni nom complet, seulement le prénom, les priorités, la correction et les exercices. Elle est en lecture seule. Page non indexée.
- Expiration, coupure par le professeur, verrous de l'éval respectés à chaque appel.
- Suivi minimal : fait ou non, meilleur score, une date. Aucune réponse, aucun texte.
- Six enseignants dans la base : chaque table porte `user_id`, et les politiques prouvent que l'éval appartient au professeur.
- À prévoir avec le chantier « documents de l'année » : ce qui est effacé en fin d'année (liens, suivi). Aujourd'hui, rien ne purge les notes.
- Une ligne d'information aux familles (ENT ou carnet) quand la fonction s'ouvre : ce que fait le QR, ce qui est enregistré.

## 8. Usage en classe

- Le téléphone n'est pas supposé autorisé en cours : les exercices se font à la maison, en salle informatique ou au CDI. En classe, la version papier du lot 0.
- Présenter le QR une fois, à la remise des copies.

## 9. Risques qui restent

| Risque | Parade |
|---|---|
| Le moteur d'exercices grossit | Trois types, puis trois ; chaque ajout est un lot |
| Charge de rédaction à chaque éval | Banque de soucis transversaux ; 3 exercices par souci ; validation de Thomas sur une vingtaine d'exercices |
| Attribution fausse d'un souci | Plafond de 3, tout reste ouvert, résumé et retouche avant ouverture |
| Les élèves ne scannent pas | Le suivi du lot 4 le montrera ; le lot 0 papier ne dépend pas du QR |
| Note modifiée après impression | La page du QR ne montre pas la note ; les priorités sont dans leur propre table |
| Fiche plus longue, deux fois plus de papier | QR de 17 mm à droite des priorités ; annonce du nombre de pages avant l'export |

## 10. Décisions de Thomas (03/12/2026 : « Je valide tout »)

1. **Règle du 25/11** : exception acceptée. Un QR personnel sur la fiche de correction, qui ne donne le corrigé qu'après publication et une fois les rattrapages faits. Écrite dans `_Claude/projet-assistant/regles-permanentes.md`.
2. **Page du QR sans la note** : validé. La note reste sur la feuille et derrière le code de l'élève.
3. **Suivi** : enregistré seulement quand l'élève entre son code.
4. **Lot 0** : à faire dès cette semaine pour le devoir commun (papier et lien Pronote, sans QR).
5. **Impression** : le QR n'existera que sur le PDF du site. Les fiches avec QR s'impriment donc depuis le site.

## 11. Revérification dans le code au début du lot 1 (03/12/2026)

Tient toujours : `lib/correctionsPdf.ts` (`buildCorrectionsPdf`, `drawSheet`, une ou deux fiches par page) ; la réimpression d'un seul élève depuis `CopyViewer.tsx` et `StudentGradeModal.tsx` passe déjà par la même fonction que la fenêtre (`downloadCorrectionsPdf`), ce qui simplifie le lot 3 ; `qrModules` (QR version 4) ; `depot-cours` refuse toujours une page sur mesure pour une correction (`linkTarget("qr", …)`) ; `written_assessments.library_correction_board_id` (095) est en production ; `get_student_grades`, `resolve_student_code` et `is_real_account` du dépôt sont identiques à la production.

Corrigé dans ce plan :
- Prochain numéro de migration : 108, pas 106 (106 et 107 pris par des branches non fusionnées).
- Verrous : le plan oubliait l'onglet Notes ouvert à la classe ; et « note visible » et « corrections visibles » ne s'emboîtent pas. `_assessment_release` rend donc quatre booléens.
- La génération des liens a besoin d'une cinquième petite table, puisque « Couper » supprime les lignes.
- `remediation_progress` porte `user_id`.
- Réponse du QR : deux messages (« plus valable », « pas encore disponible ») au lieu d'un seul, pour tenir le § 4.4.
- `version-mobile/rules.ts` a maintenant deux sortes de liens (`qr`, `share`).
- Le filet de sécurité du § 4.2 est rattaché au lot 4.

Ce que le lot 1 contient : la migration 108, la fonction Edge `eval-eleve` (`get`, `links`, `revoke`), le réglage `verify_jwt = false` dans `supabase/config.toml`, et deux fichiers de tests (`evalEleve.test.ts`, logique de la fonction ; `remediationDb.test.ts`, la migration jouée dans une vraie base PostgreSQL en mémoire, PGlite). Avant le déploiement : poser le secret `EVAL_ELEVE_SECRET` (le changer ensuite changerait tous les QR).

## 12. La séance d'une éval (demande de Thomas, 14/12/2026)

Demande : que le QR mène à une vraie séance (correction, exercices, avancement) dans l'espace de l'élève, avec le sentiment d'avancer. Le premier plan (code mémorisé sur le téléphone, tampons automatiques, badges, journal des scans) a été relu par deux relecteurs indépendants et n'a pas été codé tel quel. Ce qui est retenu, et pourquoi :

1. **Un exercice compte quand il est réussi**, pas quand il est fait (PR 256). Sinon le bonus se gagne en cliquant n'importe quoi. Un modèle compte dès que l'élève a comparé sa réponse. Le serveur fait confiance au score que la page déclare : c'est un entraînement, pas une évaluation, et la règle écarte le clic au hasard, pas la triche décidée.
2. **Pas de code mémorisé sur le téléphone.** Le code d'un élève ne se change pas et ouvre son espace chez tous ses professeurs ; le garder dans un téléphone prêté ou partagé l'exposerait. Le QR ouvre la séance sans code, comme avant. L'espace élève ouvre la même séance, une fois le code tapé, depuis l'onglet Notes (bouton « Mes exercices »).
3. **Une seule porte côté serveur.** Depuis l'espace élève, la fonction `eval-eleve` retrouve le lien du QR de l'élève pour cette éval (code vérifié, tentatives comptées par adresse comme pour `student-doc`) puis suit exactement le chemin du QR : mêmes verrous (`_eval_link_get`), mêmes écritures. La séance n'existe donc dans l'espace élève que si des QR ont été créés pour l'éval et sont encore valables.
4. **Le sentiment d'avancer, sans collection.** Un anneau par priorité (exercices réussis sur exercices de la page), un décompte « x priorités sur n terminées », une feuille « Priorité terminée » qui propose la suivante, et « Tu as corrigé ton erreur » quand un exercice raté est réussi au nouvel essai. Pas de badge verrouillé, pas de série de jours, pas de tampon automatique : rien qui récompense autre chose que le travail sur ses priorités, et rien qui se compare entre élèves.
5. **Le bonus est montré tel qu'il est enregistré.** La page affiche « Bonus gagné : +0,5 » d'après ce que le serveur a écrit, jamais un total possible. Si le professeur a fixé le bonus à la main, la page ne parle pas de points.
6. **Une date limite pour le bonus** (migration 113, `written_assessments.training_bonus_until`). Sans elle, une note peut changer après un conseil de classe, puisqu'un QR vit 60 jours. Pas de date par défaut : le professeur la fixe par éval, depuis le suivi. Après ce jour (inclus, heure de Paris), le serveur n'écrit plus le bonus ; les exercices restent ouverts et continuent de s'enregistrer.
7. **Suivi du professeur, court.** Un clic sur l'en-tête « Bonus entr. » du carnet ouvre, pour l'éval : la date limite, le nombre d'élèves qui ont commencé, et par élève les priorités terminées, les exercices réussis sur faits, le bonus et le jour du dernier exercice. Pas de journal des visites : le serveur ne garde que le fait et le meilleur score de chaque exercice.

Ce qui change dans le code : `eval-eleve` (appel `sessions`, accès par code, champ `bonus` rendu par `get` et `progress`), `src/lib/evalPage.ts`, `components/eval-eleve/` (`EvalSession.tsx`, `useEvalSession.ts`, `StudentEvalSession.tsx`), `StudentGrades.tsx`, `components/carnet/TrainingFollowDialog.tsx`.

Reste ouvert : la page de correction sur mesure (lot 5, étage 2) ; un bonus calculé d'après des exercices vérifiés par le serveur, si un jour le bonus pèse plus.
