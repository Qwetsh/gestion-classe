# Fiche d'un cours sur le calendrier de l'accueil : titre, note, cours précédent, refonte

État : lots 1 et 2 codés le 29/11/2026 (branche feat/fiche-cours-accueil, migration 105 appliquée) ; guide animé à refaire dans une PR à part.

La fiche qui s'ouvre au clic sur un cours du calendrier de l'accueil (`src/components/home/modules/LessonPopover.tsx`, 579 lignes, 300 px de large) a grossi chantier après chantier : séance enregistrée, note, cahier de texte, tableau du cours (avec choix d'activité et copie vers les autres classes), dernier tableau projeté, élèves à surveiller, boutons. Ce plan ajoute ce que Thomas demande, puis remet la fiche en ordre.

---

## 1. Ce que Thomas demande

1. Le champ « Note pour ce cours » devient **« Titre du cours »** (une ligne : « Activité 2 — La digestion »).
2. Une **« Note pour ce cours »** reste disponible, en dessous (le texte libre d'aujourd'hui : rendre les copies, interro…).
3. Le **titre du cours précédent** de la même classe s'affiche, pour se souvenir où on en était.
4. La fiche est trop chargée : la rendre lisible.

---

## 2. Lot 1 : titre, note, cours précédent

### Base de données (migration 105, appliquée le 29/11/2026)

- Ajouter une colonne `title` (texte, facultative) à la table `lesson_notes`. Une ligne existe dès qu'un titre **ou** une note est écrit ; elle disparaît quand les deux sont vides.
- `content` reçoit une valeur par défaut vide.
- Piège à éviter : le téléphone affiche un bandeau jaune pour toute ligne non « vue » de `lesson_notes`. Une ligne avec un titre et sans note donnerait un bandeau jaune vide. Parade sans toucher à l'APK : quand la note est vide, la ligne est enregistrée comme « vue » (`done = true`) ; dès qu'une note est écrite, elle redevient « non vue », comme aujourd'hui.
- Aucune donnée existante n'est modifiée : les notes déjà écrites restent des notes (pas de titre).

### Code (`src/lib/timetable/lessonNotesQueries.ts`)

- Lire et écrire `title` ; une fonction pour enregistrer le titre, une pour la note (aujourd'hui une seule).
- Nouvelle fonction « titre du cours précédent » : pour la même classe (et le même demi-groupe s'il y en a un), le dernier cours avant celui-ci qui a un titre. À défaut de titre, le nom du tableau posé sur ce cours précédent (`lesson_boards`). Requête à part, car le cours précédent peut être dans une semaine qui n'est pas chargée.
- Tests unitaires de ces fonctions.

### Écran

- En haut de la fiche, sous « 4D · lundi 30 novembre · 10 h – 11 h » :
  - **Titre du cours** : un champ d'une ligne, Entrée pour enregistrer. Si un tableau est posé sur le cours et qu'il n'y a pas de titre, un lien « Reprendre : Activité 2 — … » le remplit d'un clic.
  - En gris, juste dessous : **« Cours précédent : Activité 1 — Les aliments (mar. 24 nov.) »**. Rien s'il n'y en a pas.
- **Note pour ce cours** : en dessous, fermée par défaut (« + Ajouter une note ») pour ne plus ouvrir d'office une grande zone de saisie. Une note existante s'affiche comme aujourd'hui (Vu, Modifier, Supprimer).
- Cours passé : titre et note en lecture seule.

### À tenir à jour

- Guide animé (`public/guide/enseignant/accueil.html`, fiches « Note pour ce cours » et fiche du cours).

---

## 3. Lot 2 : remettre la fiche en ordre

### Ce qui ne va pas aujourd'hui

- Tout est ouvert en même temps : sur un cours à venir sans tableau, la zone de note, trois boutons de tableau, la liste des activités et les copies possibles s'empilent ; la fiche dépasse l'écran et défile.
- Les sous-choix (choisir une activité, copier vers les autres 4e) s'ouvrent **dans** une fiche de 300 px : listes serrées, défilement dans le défilement.
- Chaque section a son propre style de bouton (liens, boutons pleins, boutons larges, émojis 📄 📋).
- La même fiche sert au cours passé et au cours à venir, alors que les besoins diffèrent.

### Principe

Une fiche courte qui dit **où en est la préparation du cours**, en une ligne par sujet ; on ouvre un sujet seulement si on veut agir dessus.

### Nouvelle structure (cours à venir)

```
┌──────────────────────────────────────────┐
│ 4D · En cours                         ×  │
│ Lundi 30 nov. · 10 h – 11 h · B12        │
│ Activité 2 — La digestion          (titre, modifiable)
│ Cours précédent : Activité 1 — Les aliments
├──────────────────────────────────────────┤
│ Note        Rendre les copies…        ›  │
│ Tableau     Activité 2 (préparé)      ›  │
│ Cahier      À recopier                ›  │
│ À surveiller  3 élèves                ›  │
├──────────────────────────────────────────┤
│ [ Lancer la séance ]  Plan de classe  Élèves │
└──────────────────────────────────────────┘
```

- Chaque ligne montre son état en quelques mots (« Aucun », « Préparé », « À recopier », « Copiée »). Un clic la déplie sur place ; une seule ligne dépliée à la fois.
- Les choix longs sortent de la fiche : choisir une activité, lier une activité, copier vers les autres classes s'ouvrent dans une **fenêtre au centre de l'écran**, assez large pour lire les titres.
- « Dernier tableau projeté » disparaît comme section : il devient une suggestion dans la ligne Tableau quand aucun tableau n'est posé.
- Une ligne qui n'a rien à dire ne s'affiche pas (pas de « À surveiller : 0 »).
- Boutons : un seul style de bouton principal, un seul style de lien ; plus d'émojis.

### Cours passé

En-tête (titre, cours précédent), puis : Séance enregistrée (bonus, malus, absents, lien), Note (lecture seule), Cahier de texte, Tableau (consulter). Pas de bloc de préparation.

### Découpage du code

La fiche passe en plusieurs petits fichiers (`src/components/home/modules/lesson/`) : en-tête, ligne Note, ligne Tableau, ligne Cahier, ligne À surveiller, fenêtre « choisir une activité », fenêtre « copier vers ». Aucun ne dépasse quelques centaines de lignes ; la logique déjà dans `src/lib/` ne bouge pas.

### Étapes

1. Maquette HTML cliquable de la nouvelle fiche (cours à venir, cours en cours, cours passé), à valider par Thomas avant tout code.
2. Code après accord, sur une branche à part.
3. Guide animé refait.

---

## 4. Vérifications prévues

- `npx tsc -b` et `npm test` dans `gestion-classe-web/`.
- Migration appliquée sur la base, types régénérés (`npm run db:types`).
- Fiche ouverte dans l'app connectée : cours à venir, en cours, passé, sans classe reliée, annulé ; avec et sans tableau, note, titre.
- Téléphone : vérifier qu'un cours avec un titre et sans note n'affiche pas de bandeau jaune vide (essai réel nécessaire, sinon le dire).

## 5. Questions pour Thomas

1. Le titre doit-il aussi apparaître dans la case du cours sur le calendrier (en petit, sous la classe) ?
2. Plus tard, faut-il que le téléphone reprenne ce titre comme sujet de la séance au démarrage ? (Demande une mise à jour de l'app mobile et un APK.)
