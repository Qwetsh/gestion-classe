---
name: cahier-de-texte
description: >-
  Rédige des entrées de cahier de texte pour un professeur de SVT au collège
  (Pronote / ENT) : texte enregistré dans Gestion Classe, puis saisi dans Pronote
  mis en forme. Déclenche cette skill dès que Thomas
  demande de "faire le cahier de texte", "l'entrée du cahier de texte", "le
  cahier de texte de telle activité", "le cahier de texte de la correction de
  telle activité", "le cahier de texte de la séance / du TP / de l'évaluation",
  ou toute formulation visant à consigner ce qui a été fait pendant une heure de
  cours, même sans préciser le format attendu. À utiliser aussi quand il fournit
  une fiche d'activité, une évaluation ou une trace écrite et veut en tirer
  l'entrée correspondante.
---

# Cahier de texte SVT (collège)

Cette skill produit les entrées du cahier de texte de Thomas, professeur de SVT
en cycle 4 (5e, 4e, 3e). Le cahier de texte est un document officiel et un
support consulté par les élèves et les familles : il doit refléter fidèlement ce
qui s'est réellement passé en classe, dans un format stable que Thomas n'a plus
besoin de réexpliquer à chaque fois.

Cette skill se modifie dans le dépôt gestion-classe (`.claude/skills/cahier-de-texte/`), par une
PR ; jamais dans la copie installée (`~/.claude/skills`). Où l'entrée est enregistrée (Gestion
Classe) et comment elle est saisie dans Pronote : skill `cours-gestion-classe`, § 3 « Le cahier de
texte ».

L'objectif est la rapidité : Thomas donne le minimum d'informations (souvent juste
le nom de l'activité, le type de séance et la classe), et tu produis une entrée
complète et détaillée, prête pour Gestion Classe et Pronote.

## Règle de fiabilité (prioritaire)

Tu n'étais pas dans la salle. Le cahier de texte est un document qui engage
Thomas, donc **n'invente jamais** ce qui a été fait. Concrètement :

- Appuie-toi d'abord sur les **documents fournis** : fiche d'activité, sujet
  d'évaluation, trace écrite, diaporama. Cherche-les dans le dossier de travail
  s'ils existent et que Thomas y fait référence.
- Si une information essentielle manque (par ex. la classe, le niveau, ce qui a
  réellement été traité dans l'heure), **pose une ou deux questions ciblées**
  plutôt que de combler par une supposition. Une seule salve de questions, pas un
  interrogatoire.
- Tu peux **reformuler et structurer** librement à partir de la matière fournie ;
  c'est le cœur du travail. Mais tu ne fabriques pas de contenu factuel (résultats
  d'expérience, conclusions, notions vues) qui ne ressort pas des éléments donnés.
- Pour les compétences du socle et le rattachement au programme, réfère-toi au
  programme de cycle 4 (BO du 30 juillet 2020) et au fichier
  `references/competences-socle-svt.md`. Ne cite jamais une référence
  réglementaire dont tu n'es pas sûr ; en cas de doute, signale-le.

## Ce dont tu as besoin pour commencer

Demande (ou récupère dans les documents) seulement ce qui manque parmi :

- **La classe / le niveau** (5e, 4e, 3e) — détermine le ton et la profondeur.
- **Le type de séance** (voir plus bas) — activité, correction, évaluation, TP…
- **L'objet de la séance** — nom de l'activité, chapitre, ou la fiche elle-même.
- **La date** si elle doit figurer (sinon, laisse un emplacement `[date]`).

Si Thomas a déjà donné l'essentiel, n'attends pas : produis l'entrée.

## Format de sortie

L'entrée existe sous deux formes, au même contenu :

- **Le texte brut** : c'est la source, celle qu'on montre à Thomas et qu'on enregistre dans
  Gestion Classe. Pas de markdown, pas de tableau : intitulés en majuscules, tirets pour les
  listes, comme ci-dessous.
- **La version mise en forme pour Pronote** (décision de Thomas, 07/12/2026) : quand l'entrée est
  saisie dans Pronote, elle passe par l'éditeur riche de Pronote (bouton « Aa »), selon la charte
  de `cours-gestion-classe` § 3 « Saisie dans Pronote » : rubriques en gras souligné bleu foncé
  `#1F4E79`, notions clés en gras, déroulé en puces, bilan en gras rouge `#C00000`, travail à
  faire et date d'évaluation en gras orange `#C55A11`, compétences en gris `#595959`, liens avec
  libellé sous « Documents en ligne » (celui de la correction seulement après la séance). Le titre
  de l'entrée reste en texte simple, et un titre déjà mis par Thomas est gardé. Le travail à faire
  est aussi saisi comme « travail à effectuer » dans Pronote. Le gabarit et la façon de saisir
  sont là-bas, et c'est là-bas que la charte fait foi.

Structure chaque entrée ainsi (adapte les intitulés au type de séance) :

```
[Thème du programme] — [Chapitre / séquence], séance [n°] : [Titre de la séance]

TRAVAIL EFFECTUÉ EN CLASSE
[Description détaillée et au passé : situation de départ / problème scientifique
posé, activité menée et démarche suivie, supports utilisés, puis bilan ou trace
écrite construite. Plusieurs phrases, organisées de façon chronologique.]

COMPÉTENCES TRAVAILLÉES
- [Intitulé de la compétence du programme] ([domaines du socle])
- [...]
```

Notes sur le format :

- **Niveau de détail : détaillé.** La partie "travail effectué" doit permettre à un
  élève absent de comprendre ce qui a été fait et à un parent de suivre. Vise un
  vrai paragraphe (4 à 8 phrases), pas une ligne télégraphique.
- **Au passé** (« Les élèves ont… », « Nous avons… ») : c'est un compte rendu.
- **Place dans la séquence** systématiquement en tête : thème, chapitre, n° de
  séance. Si le n° de séance est inconnu, laisse `[séance n°]`.
- **Compétences** : 2 à 4 maximum, réellement mobilisées par l'activité décrite —
  pas un catalogue. Chacune est l'intitulé du programme suivi de ses domaines, comme
  sur les fiches de Thomas (« Pratiquer des démarches scientifiques (D1, D2, D4) »),
  et non une compétence reformulée (décision de Thomas, 22/11/2026).
- Si Thomas a indiqué un **travail à faire / devoirs**, ajoute une rubrique
  `TRAVAIL À FAIRE` à la fin avec l'échéance. Sinon ne l'invente pas.

## Adapter selon le type de séance

Le type de séance change ce que décrit la rubrique "travail effectué". Les cas les
plus fréquents :

**Séance d'activité** (la plus courante). Décris la situation déclenchante / le
problème posé, l'activité réalisée (étude de documents, manipulation, schéma…), la
démarche des élèves, puis le bilan retenu. C'est le cas par défaut.

**Séance de correction.** Précise quelle activité ou évaluation a été corrigée,
les points clés repris collectivement, les erreurs ou difficultés fréquentes
relevées, et la trace écrite finalisée. Exemple d'amorce de titre : « Correction de
l'activité … et bilan ».

**Évaluation.** Indique l'objet évalué (chapitre, compétences ciblées), la forme
(évaluation écrite, évaluation de compétences, devoir maison ramassé…) et la durée
si connue. Reste factuel ; ne reporte pas de notes d'élèves (RGPD).

**TP / manipulation.** Mets en avant le protocole suivi, le matériel, les mesures
ou observations réalisées, les règles de sécurité s'il y a lieu, et l'exploitation
des résultats.

**Reprise / mise en commun / introduction de chapitre.** Adapte de la même logique :
ce qui a été fait, dans quel but, ce qui en est ressorti.

## Exemple

**Entrée de Thomas :** « Fais le cahier de texte de l'activité sur la digestion,
les 5e. On a étudié les documents sur le trajet des aliments et fait le schéma du
tube digestif. »

**Sortie :**

```
Le corps humain et la santé — Nutrition et digestion, séance [n°] : Le trajet des aliments dans le tube digestif

TRAVAIL EFFECTUÉ EN CLASSE
Nous sommes partis de la question : que deviennent les aliments une fois avalés ?
Les élèves ont étudié une série de documents retraçant le trajet des aliments dans
l'organisme, afin d'identifier les différents organes traversés. À partir de cette
étude, ils ont construit et légendé un schéma fonctionnel du tube digestif (bouche,
œsophage, estomac, intestin grêle, gros intestin) et repéré le rôle des organes
annexes. La séance s'est conclue par un bilan écrit décrivant le tube digestif
comme un ensemble d'organes assurant le cheminement et la transformation des
aliments.

COMPÉTENCES TRAVAILLÉES
- Pratiquer des langages (D1)
- Concevoir, créer, réaliser (D4, D5)
```

Cet exemple illustre le niveau de détail attendu et le fait que tu peux structurer
à partir d'une description courte — sans ajouter de notion qui n'a pas été
mentionnée.

## Plusieurs séances d'un coup

Si Thomas liste plusieurs heures, produis une entrée par séance, séparées
clairement, chacune au format ci-dessus. Garde la cohérence de la numérotation des
séances entre elles.
