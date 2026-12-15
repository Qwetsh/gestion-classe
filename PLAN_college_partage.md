# Plan — Collèges partagés : un élève, un code, plusieurs professeurs

Version 2 (13/12/2026), après relecture sévère. Ce qui a changé depuis la version 1 est résumé au § 8.

## 1. Ce qu'on veut

1. À l'inscription, un questionnaire demande « Dans quel collège enseignez-vous ? ». Les comptes déjà créés reçoivent un rappel tant qu'ils n'ont pas répondu.
2. Si le collège existe déjà dans l'app, on le dit, on montre ses classes, et le professeur coche celles qu'il a. Il récupère alors les élèves **sans les recréer** : même élève, même code élève. Un élève a un seul code pour tous ses professeurs.
3. Deux sortes de comptes : les comptes « complets » (Thomas, sa compagne), qui ont toutes les fonctions (correction par Claude, etc.), et les comptes standard.

## 2. Ce qui existe déjà (vérifié en base le 13/12/2026)

### Le socle, en service mais jamais utilisé

Les migrations 043 (collèges partagés) et 096 (adhésion soumise à l'accord d'un administrateur) sont appliquées. Rien dans le site ni dans le mobile ne s'en sert : zéro collège, zéro membre, zéro classe rattachée.

- `student_identities` porte le code élève ; chaque ligne `students` (une par professeur) pointe vers une identité ; `students.student_code` en est une copie. Le pseudo est propagé à tous les professeurs de l'élève.
- `schools`, `school_members` (rôle `admin`/`member`, état `pending`/`active`), `school_classes` (par année scolaire).
- Fonctions : chercher, créer, demander à rejoindre, accepter, retirer, lister les classes du collège, rattacher une classe, lister les élèves d'une classe du collège, importer des élèves (même identité, donc même code).
- Un professeur = un collège au plus. Un membre en attente ne voit rien. Comptes anonymes exclus.

### Les droits réservés aujourd'hui

| Quoi | Comment | Remarque |
|---|---|---|
| Correction par Claude | table `ai_correction_allowed_users` (1 compte), lue par `corriger-copie` et `can_use_ai_correction()` | paie avec la clé Anthropic du projet |
| MP4 YouTube | liste d'adresses dans le serveur (`YT_MP4_ALLOWED_EMAILS`) | outil de cette app |
| Menu « Dev » | une adresse écrite en dur dans le site + 6 règles « Dev can … » en base | **lit les journaux et retours de tous les utilisateurs** : rien à voir avec « compte complet », à garder séparé |

### Les données

- 18 comptes réels sur le projet (dont des comptes d'autres applications), 52 comptes anonymes, 6 comptes avec des élèves, 858 élèves, aucun élève partagé.
- Des doublons existent déjà : une paire de comptes a 116 pseudos en commun, une autre 18 ; 6 pseudos sont en double chez un même professeur. Un rapprochement par pseudo seul fera donc des erreurs.
- Aucun élève témoin en base aujourd'hui.

## 3. Ce qui casse dès qu'un code mène à deux professeurs

Inventaire fait sur les définitions **en production**, pas sur le dépôt.

| Chemin | Avec un code partagé |
|---|---|
| Page `/eleve` | Le serveur demande de choisir le professeur ; la page affiche « Erreur inconnue ». Élève bloqué. |
| Fonctions élève qui prennent `p_student_id` (tampons, notes, Académie, thèmes, TP, copie corrigée, bonus) | Correctes si la page leur passe l'élève choisi ; elles ne le font pas aujourd'hui (`AcademyQuiz.tsx`, `StudentStamps.tsx`, `studentGrades.ts`, `studentThemeUnlocks.ts`, `studentTp.ts`, classeur, TP). |
| Sites hébergés (hôpital, mini-sites) : `student_work_login`, `_save`, `_get`, `_honors`, `student_open_corrections`, via `_student_work_resolve` | « Code invalide » : deux lignes pour un code. Le travail de groupe échoue aussi (il compte les professeurs). `student_work_get` prend une ligne au hasard. |
| `student_live_points`, `student_live_messages` | Prennent le plus petit identifiant de professeur : professeur arbitraire, classes mélangées. |
| `student_work_held` / `_accept_held` (travaux retenus) | Rangés par codes : un changement de code les fait échouer sans bruit. |
| `get_student_spaces` (la liste du choix) | Prend nom et matière du professeur sans regarder s'il est encore membre actif : entrées « Professeur » identiques possibles. |
| Vision élève (`/vision-eleve`) | Le professeur tombe sur le choix, peut ouvrir l'espace du collègue, et y est compté comme une vraie connexion d'élève. |
| `student-doc`, `classeur-eleve`, `tp-eleve`, `eval-eleve` (QR de remédiation), `depot-copie`, `version-mobile`, liens `/d/` et `/classeur/c/` | Corrects : filtrent sur la classe, acceptent l'élève choisi, ou ne passent pas par le code. |

### Défauts de l'existant, à corriger avant d'ouvrir le partage

1. **Identités orphelines au renvoi mobile.** Le mobile envoie les élèves par « insérer ou mettre à jour ». Le déclencheur d'avant insertion s'exécute avant que PostgreSQL ne voie que la ligne existe : chaque pseudo modifié sur le téléphone crée une identité inutile. Zéro aujourd'hui (rare), mais réel.
2. **Un code supprimé peut être redonné** à un autre élève (tirage au hasard parmi les codes libres). Un ancien code gardé dans un navigateur ou imprimé ouvrirait alors l'espace d'un autre enfant. Vrai dès aujourd'hui quand un élève est supprimé.
3. **Le déclencheur `lock_student_identity`** bloque toute modification de l'identité d'une ligne : un rapprochement de doublons serait annulé en silence.
4. **Sur le mobile, la suppression d'un élève n'arrive pas au serveur** (l'état « supprimé » n'est pas envoyé, la synchro suivante le fait réapparaître).
5. **Les règles du collège sont trop larges** : tout membre actif lit les élèves (et leurs aménagements) de **toutes** les classes du collège et peut les importer, sans avoir la classe. Le pseudo est propagé par n'importe quel professeur de l'élève, même parti du collège.
6. **Faux collège** : le nom affiché de l'administrateur est libre ; l'UAI est unique, donc le premier venu qui le prend oblige les vrais professeurs à le rejoindre.
7. **Année scolaire** : la table `classes` n'a pas d'année ; l'année du collège bascule le 1er août (heure UTC). Au 1er août, toutes les classes rattachées pointent vers l'année finie et la page du collège paraît vide.

## 4. Principes

- **Chaque professeur garde sa ligne élève.** Notes, événements, tampons, aménagements restent chez lui. Seuls le code et le pseudo sont communs.
- **Un code ouvre l'espace de l'élève chez tous ses professeurs.** C'est voulu pour l'élève ; pour un professeur qui connaît le code, voir question 2.
- **Compte complet = toutes les fonctions, jamais les données des autres**, ni l'outil Dev.
- **Administrateur du collège ≠ compte complet.** Il accepte les demandes de son collège, c'est tout.
- **On ne voit et on n'importe que les élèves d'une classe qu'on a.**
- **Rien n'est ouvert tant que l'espace élève, les sites hébergés et le mobile ne savent pas gérer un code partagé.** Le partage s'ouvre au dernier lot.
- **Un code retiré n'est jamais redonné.**

## 5. Lots

Une branche et une PR par lot. Migrations à partir de 109 (106-107 réservées par deux branches non fusionnées ; 109 et suivantes libres dans toutes les branches et en production).

### Lot A — Comptes complets (indépendant, peut passer en premier)

Migration 109, PR web + fonctions serveur.

1. Table `account_privileges (user_id, level, granted_at, note)`, fermée à l'app. Comptes ajoutés par SQL à l'application, jamais dans un fichier du dépôt.
2. `my_account_level()` : `complet` ou `standard`, pour le compte connecté seulement.
3. `can_use_ai_correction()`, `corriger-copie` et `youtube-mp3` lisent la nouvelle table. Déploiement : migration d'abord, fonctions serveur ensuite. L'ancienne table est supprimée dans une PR suivante.
4. Site : `src/lib/accountLevel.ts` ; tous les boutons réservés passent par lui.
5. Le menu Dev et ses 6 règles ne changent pas et restent liés au seul compte de Thomas.

Vérifié quand : bouton « Corriger avec Claude » vu par les deux comptes complets et pas par un compte standard de test ; appel direct de `corriger-copie` refusé à ce compte.

### Lot B — Espace élève sûr pour un code partagé (rien de visible)

Migration 110, PR web.

1. **`/eleve`** : écran « Avec quel professeur ? » (matière, nom, classe), choix gardé dans l'appareil par code, lien « Changer de professeur ». L'élève choisi est passé à **toutes** les fonctions de toutes les pages élève (liste au § 3). Les appels directs à la base de `StudentDashboard.tsx` passent au passage dans `src/lib/studentDashboard.ts`.
2. **`get_student_spaces`** : seulement les professeurs actifs ; sinon libellé distinct (« Professeur de 4C »).
3. **Vision élève** : passe l'identifiant de la ligne du professeur, jamais le choix.
4. **Un compte enseignant connecté n'ouvre par le code que ses propres élèves** (et son élève témoin), si la question 2 le confirme. Ne bloque pas un professeur en navigation privée : c'est une barrière, pas une serrure.
5. **Déclencheur de création** : si une ligne de même identifiant existe déjà pour le même professeur, recopier son identité et son code au lieu d'en créer.
6. **Codes retirés** : table `retired_student_codes`, remplie à chaque purge d'identité, exclue du tirage. Corrige aussi le défaut d'aujourd'hui.
7. **Contrôle d'ensemble** rejoué à chaque lot : toutes les fonctions exécutables sans compte, hors déclencheurs, qui lisent `students`, plus une recherche dans `supabase/functions`. Chacune est classée « sûre » avec sa raison.
8. **Essais** en transaction annulée, sous le rôle `authenticated` avec une identité simulée (sinon la sécurité par ligne est contournée et l'essai ne prouve rien) : renvoi mobile `INSERT … ON CONFLICT (id) DO UPDATE` ; élève partagé entre deux professeurs fictifs ; chaque fonction élève avec et sans choix. Transactions courtes : elles verrouillent la table en production.

Vérifié quand : essais passés ; `/eleve` essayée avec un élève témoin créé pour l'occasion, sans changement visible ; synchro mobile avec un pseudo modifié, essayée sur téléphone.

### Lot C — Sites hébergés et travaux d'élèves

Migration 111, après lecture du code des sites hébergés (hors du dépôt : hôpital virtuel, mini-sites).

1. Règle pour un groupe de codes : le **professeur commun à tous les codes** ; s'il y en a plusieurs, celui qui a déjà l'activité ; sinon refus clair (« Demande à ton professeur d'ouvrir l'activité »). L'activité doit alors être créée d'avance par le professeur, plus au premier envoi d'un élève partagé. Complété par la migration 116 (15/12/2026) : quand aucun professeur n'a encore l'activité, la fiche va à celui qui utilise déjà ce site (début de la clé avant le premier tiret, « hopital », « 4e », « escape ») ; l'activité se crée chez lui au premier envoi. Refus seulement si aucun, ou plusieurs, utilisent ce site.
2. Même règle pour `student_live_points` et `student_live_messages`.
3. Si un paramètre doit être ajouté, l'ancienne version de la fonction est supprimée dans la même migration (deux versions d'une même fonction se gênent).
4. Travaux retenus : rangés par identifiant d'élève plutôt que par codes, ou au moins avertir.

Vérifié quand : essais en transaction annulée ; un site hébergé essayé avec l'élève témoin.

### Lot D — Resserrer les règles du collège

Migration 114 (prévue 112, renumérotée : 112 et 113 pris entre-temps par le bonus d'entraînement).

1. **Liste et import des élèves d'une classe du collège : seulement si j'y ai rattaché une de mes classes** (non supprimée). Fini la vue sur tout le collège.
2. **Aménagements** : selon la précision attendue (§ 7, point 3). Soit chacun saisit les siens (rien n'est recopié à l'import), soit une saisie commune à tous les professeurs de l'élève. Dans ce second cas, il faut les porter par l'identité, pas par la ligne de chaque professeur, et les propager comme le pseudo, seulement entre membres actifs d'un collège vérifié. Ce cas demande sa propre migration et ses propres essais.
3. **Pseudo** : propagé seulement entre membres actifs d'un même collège. Le site prévient avant de modifier un pseudo partagé.
4. **Départ d'un membre** (ou retrait par l'administrateur) : ses lignes partagées reçoivent de nouvelles identités, donc de nouveaux codes chez lui seulement ; la liste imprimable des nouveaux codes lui est proposée. Prévenir l'administrateur promu automatiquement ; prévenir avant de supprimer un collège qui a des demandes en attente.
5. **Collège vérifié** (question 4) : colonne `verified_at`. Tant que le collège n'est pas vérifié par Thomas, on peut le créer et le rejoindre, mais pas importer d'élèves. Un UAI déjà pris par un collège non vérifié est arbitré par Thomas.
6. **Classes** : `link_class_to_school_class` refuse une classe supprimée ; nom normalisé amélioré (« 5A », « 5ème A », « 5e A » → même clé).
7. **Année** : bascule à l'heure de Paris ; de juillet à septembre, la page montre les deux années et demande laquelle. Au 1er août, la page propose de rattacher les classes de la nouvelle année ; rien n'est rattaché automatiquement. Les codes suivent l'élève d'une année à l'autre.

Vérifié quand : essais en transaction annulée, cas par cas.

Fait en base (migration 114, appliquée le 14/12/2026). Reporté au lot F, faute de page où l'afficher : l'avertissement avant de modifier un pseudo partagé, le choix entre deux années de juillet à septembre (la base fournit `school_years_on_offer()`), la liste imprimable des nouveaux codes (la base les garde dans `student_code_changes`), l'avis à l'administrateur promu (`promoted_at`, `dismiss_school_promotion()`) et l'avertissement avant de supprimer un collège qui a des demandes en attente (`remove_school_member` refuse sans `p_force`).

### Lot E — Mobile minimum (avant toute ouverture)

PR dans le dépôt mobile, APK depuis `master`, essai sur téléphone.

1. **Associer un vrai nom à un élève existant** : l'import Excel rapproche les élèves déjà présents dans la classe par pseudo au lieu d'en créer (aujourd'hui il les crée tous). Un pseudo ambigu n'est jamais apparié tout seul.
2. Avertir avant de modifier le pseudo d'un élève partagé.
3. Corriger la suppression d'un élève qui n'arrive pas au serveur (défaut 4).
4. Vérifier que le pseudo modifié par un collègue remplace le pseudo local sans perdre le vrai nom.

Côté site : l'import de liste dans une classe rattachée doit, lui aussi, écarter les élèves déjà présents (à vérifier, sinon même correctif).

Vérifié quand : sur téléphone, élève récupéré, vrai nom associé, séance, synchro, suppression.

Fait le 14/12/2026 :
- Point 1 : import Excel du téléphone rapproché des élèves de la classe (PR mobile « import rapproché »). Pseudo comparé sans majuscules, accents ni ponctuation (le site écrit « Léa MA. », le téléphone « Léa MA »). Ambigu : laissé de côté et signalé ; appui long sur l'élève sans vrai nom → « Associer un vrai nom » (avertit si le nom ne donne pas le pseudo).
- Point 2 : sans objet sur le téléphone, qui ne permet pas de modifier un pseudo ; l'avertissement vit au lot F (site).
- Point 3 : déjà écrit dans la PR mobile #13 (sur #12), pas encore essayée sur téléphone.
- Point 4 : tenu par construction (le vrai nom est dans une table locale à part ; la réception ne réécrit que `students`). Cas limite : un élève modifié sur le téléphone et pas encore envoyé renvoie son ancien pseudo, qui repart chez les collègues.
- Site : l'import de liste écarte les élèves déjà dans la classe (`src/lib/classImportDedup.ts`).

### Lot F — Page « Mon collège » et questionnaire (ouverture)

Migration 115 (prévue 113, renumérotée ; fonction « partagé avec »), PR web. Types de la base régénérés (`npm run db:types` ; à la main si la commande casse, et le dire dans la PR).

Nouvelle page sous le menu Classes, code dans `src/lib/schoolQueries.ts`. La modification de pseudo vit dans `Classes.tsx` (1 918 lignes) : en sortir le code concerné avant d'y toucher.

- **Sans collège** : chercher (nom, commune, UAI) ou créer.
- **En attente** : « L'administrateur de ce collège doit accepter ta demande. » « Retirer ma demande ».
- **Membre** : collègues (nom, matière), « Quitter le collège ».
- **Administrateur** : demandes en attente (Accepter / Refuser), retrait d'un membre ; pastille sur l'accueil.
- **Classes du collège** : nom, nombre d'élèves, professeurs. « J'ai cette classe » → rattacher une de mes classes ou en créer une. Puis « Récupérer les élèves » : liste cochable, **rien de coché par défaut** sauf « tout cocher » explicite (demi-groupes, options).
- **Fiche élève** : « Partagé avec : SVT, Français ».

Questionnaire : pour un nouveau compte, au premier écran après connexion ; pour un compte existant, un bandeau sur l'accueil (« Plus tard » = 30 jours, « Je travaille seul » = pour toujours). Comptes anonymes exclus. Si l'établissement des documents est vide, il est rempli avec le collège choisi. Les classes ne sont proposées qu'après l'accord de l'administrateur.

Vérifié quand : parcours complet sur le site publié avec le compte de Thomas et un compte de test, dans un collège d'essai **avec une classe d'élèves fictifs** (jamais les vrais élèves de Thomas), collège et lignes du compte de test supprimés à la fin.

Fait le 15/12/2026 (PR web, migration 115 appliquée le même jour) :
- Page « Mon collège » (`/college`, menu Classes ; `src/pages/MySchool.tsx`, `src/components/school/`, `src/lib/schoolQueries.ts`) : sans collège, en attente, membre, administrateur ; classes du collège (rattacher, créer, détacher, déclarer les siennes) ; « Récupérer les élèves », rien de coché par défaut. Un élève dont le pseudo est déjà dans ma classe est signalé et laissé de côté par « Tout cocher » (sans doute le même enfant, créé chez moi avec un autre code : c'est le lot G).
- Reports du lot D : avertissement avant de modifier un pseudo partagé (`Classes.tsx`, logique dans `schoolQueries.ts`) ; choix de l'année de juillet à septembre ; liste imprimable des nouveaux codes ; avis à l'administrateur promu ; double confirmation avant de quitter un collège qui a des demandes en attente.
- « Géré par » : pas de fonction à part, `list_school_classes` donne déjà les professeurs de chaque classe.
- Questionnaire : fenêtre pour un compte sans classe, bandeau sinon ; « Plus tard » 30 jours, « Je travaille seul » pour toujours (préférence `school_prompt`) ; demandes en attente signalées à l'administrateur sur l'accueil.
- Types de la base ajoutés à la main (`npm run db:types` casse la compilation ailleurs).
- Vu à l'écran sur le site local avec des réponses de base fictives (aucune donnée réelle) ; pas vus : la fiche élève et l'avertissement de pseudo. Parcours réel avec un compte de test : à faire.

### Lot G — Doublons existants : rapprochement supervisé, pas d'écran

Pour la ou les deux paires de collègues réelles, une procédure SQL faite par Claude avec Thomas, classe par classe :

1. Copie des lignes visées. Sauvegarde de la nuit vérifiée.
2. Liste des paires proposées par pseudo dans les classes rattachées ; les ambiguës sont tranchées à la main par les professeurs.
3. Le professeur dont les codes changent est choisi avec eux (celui dont les élèves se connectent le moins). Dérogation contrôlée au déclencheur de verrou, mise à jour de l'identité **et** de la copie `students.student_code`, ancien code versé aux codes retirés, journal pour annuler.
4. Avant : liste imprimable des nouveaux codes ; travaux retenus des sites hébergés traités. Après : contrôle (zéro orpheline, zéro écart code/identité).

Un écran de rapprochement ne sera fait que si d'autres collèges en ont besoin.

## 6. Ce qu'on ne fait pas maintenant

- Un professeur dans deux collèges (complément de service) : l'index « un professeur = un collège » reste.
- Le même élève dans deux classes d'un même professeur (classe + option) : interdit par la base (une ligne par professeur et par élève).
- Les aménagements ne se mettent pas à jour d'un professeur à l'autre.
- Une vue « tous les collèges » pour Thomas : la surveillance se fait par SQL.

## 7. Décisions de Thomas (13/12/2026)

1. **Comptes complets** : toutes les fonctions, mais ni les élèves des autres ni l'outil Dev. D'accord « pour l'instant ». Fonctions réservées : correction par Claude et MP4 ; liste à compléter plus tard. Comptes à inscrire : celui de Thomas et celui de sa compagne (confirmé dans la conversation le 13/12/2026 ; l'adresse n'entre jamais dans le dépôt).
2. **Un professeur n'ouvre pas l'espace d'un élève chez un collègue** : décidé. Lot B, point 4 : un compte enseignant connecté n'ouvre par le code que ses propres élèves.
3. **Aménagements** : copiés à la récupération de l'élève, ensuite chacun gère les siens (précisé le 13/12/2026). Une modification chez un professeur n'arrive pas chez les autres.
4. **Collèges vérifiés par Thomas** avant toute récupération d'élèves : décidé (lot D, point 5).
5. **Doublons** : deux collègues du collège de Thomas ont un compte. L'une n'a pas encore d'élèves. L'autre a 112 pseudos en commun avec Thomas : c'est la paire du lot G. La compagne de Thomas n'est pas dans ce collège. Les 17 pseudos communs entre deux autres comptes ne concernent pas ce collège ; on ne rapproche rien là sans l'accord des intéressés.

## 8. Relecture du 13/12/2026 : ce qui a changé

Une relecture indépendante, en lecture seule sur la base, a trouvé 14 constats ; chacun des plus graves a été revérifié avant correction.

- **Bloquant** — le correctif du déclencheur prévu en v1 aurait fait échouer toute modification de pseudo envoyée par le mobile, pour tous les professeurs (PostgreSQL vérifie l'identité obligatoire avant de voir que la ligne existe). Corrigé : recopier l'identité existante (lot B, point 5).
- **Bloquant** — la règle v1 « le professeur qui possède l'activité » ne marche pas : les sites hébergés créent l'activité au premier envoi, la connexion n'a pas de clé, le travail de groupe compte les professeurs. Devenu le lot C.
- Chemins oubliés en v1 : connexion et envois des sites hébergés, travaux retenus, liste du choix, vision élève, pages élève qui n'envoient pas l'élève choisi.
- Règles du collège trop larges (lecture et import de tout le collège, propagation du pseudo par n'importe qui) : lot D.
- Le « nom de l'administrateur » ne protège pas d'un faux collège : remplacé par la vérification des collèges.
- Le rapprochement v1 était annulé par le déclencheur de verrou et pouvait redonner un ancien code : codes retirés (lot B), rapprochement supervisé (lot G).
- Le mobile aurait recréé en double les élèves récupérés : lot E avant l'ouverture.
- Le passage d'année ne pouvait pas être remis à plus tard : lot D, point 7.
- L'outil Dev est séparé des comptes complets.
- Essais : sous le rôle réel, avec élève témoin créé, jamais avec les vrais élèves.
