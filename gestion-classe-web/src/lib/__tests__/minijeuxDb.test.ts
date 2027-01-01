import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Base, JEU, PROF_AILLEURS, PROF_ANGLAIS, PROF_SVT, Poste, classeFictive, parties, type Fictif, type Json } from './minijeuxFictif';

// Migration 117 (mini-jeux) essayée sur une classe fictive, dans une base en mémoire.

let b: Base;
let f: Fictif;
const ouvre = (uid: string, classe: string, ouvert = true) =>
  b.prof(uid, () => b.rpc('minijeu_ouvrir', { p_jeu: JEU, p_class_id: classe, p_ouvert: ouvert }));
const entrer = (code: string) => b.jeu(() => b.rpc('minijeu_entrer', { p_jeu: JEU, p_code: code }));
const classe = (uid: string, id: string) => b.prof(uid, () => b.rpc('minijeu_suivi_classe', { p_jeu: JEU, p_class_id: id }));
const eleve = (uid: string, id: string) => b.prof(uid, () => b.rpc('minijeu_suivi_eleve', { p_jeu: JEU, p_student_id: id }));
const poste = (...prenoms: string[]) => new Poste(b, f).entre(...prenoms);
const nb = (table: string) => b.val<number>(`select count(*)::int from ${table}`);

beforeAll(async () => { b = await Base.neuve(); }, 60_000);

beforeEach(async () => {
  await b.vide();
  f = await classeFictive(b);
  await ouvre(PROF_SVT, f.classeSvt);
  await ouvre(PROF_ANGLAIS, f.classeAnglais);
  await ouvre(PROF_AILLEURS, f.classeAilleurs);
});

describe('entrer avec son code', () => {
  it('rend le prénom, la classe et un accueil vide, jamais les aménagements', async () => {
    const r = await entrer(f.code.Lina);
    expect(r).toMatchObject({ prenom: 'Lina', classe: '5e Fictive', accueil: { parties: [], liste: [], profil: { succes: {}, rencontres: [], rev: 0 } } });
    expect(JSON.stringify(r)).not.toMatch(/has_|ppre|"pai"|Prof |identity|user_id/);
    expect(JSON.stringify(r)).not.toContain(f.code.Lina);
  });
  it('distingue code inconnu et jeu fermé ; sans classe ouverte, rien', async () => {
    expect((await entrer('12')).erreur).toBe('code_inconnu');
    const libre = (await b.val<string>(`select lpad(g::text, 6, '0') from generate_series(0, 999999) g where not exists (select 1 from student_identities i where i.student_code = lpad(g::text, 6, '0')) limit 1`));
    expect((await entrer(libre)).erreur).toBe('code_inconnu');
    await ouvre(PROF_AILLEURS, f.classeAilleurs, false);
    expect((await entrer(f.code.Tom)).erreur).toBe('ferme');
  });
  it('un seul des deux professeurs suffit à ouvrir', async () => {
    await ouvre(PROF_SVT, f.classeSvt, false);
    expect((await entrer(f.code.Lina)).classe).toBe('5e Fictive (anglais)');
    await ouvre(PROF_ANGLAIS, f.classeAnglais, false);
    expect((await entrer(f.code.Lina)).erreur).toBe('ferme');
  });
  it('trop de codes inconnus : message clair, mais les élèves déjà entrés continuent d’enregistrer', async () => {
    const p = (await poste('Lina')).nouvelle();
    const pris = new Set(Object.values(f.code));
    for (let i = 0, n = 0; n < 30; i++) {
      const c = String(900000 + i);
      if (!pris.has(c)) { n++; await entrer(c); }
    }
    expect((await entrer(f.code.Noé)).erreur).toBe('trop_essais');
    expect((await p.sauve()).Lina.partie).toBe('gardee');
    b.ip = '198.51.100.4';
    expect((await entrer(f.code.Noé)).prenom).toBe('Noé');
  });
  it('un professeur connecté n’entre qu’avec ses propres élèves', async () => {
    const r = (uid: string) => b.prof(uid, () => b.rpc('minijeu_entrer', { p_jeu: JEU, p_code: f.code.Lina }));
    expect((await r(PROF_AILLEURS)).erreur).toBe('code_inconnu');
    expect((await r(PROF_SVT)).prenom).toBe('Lina');
  });
});

describe('jetons', () => {
  it('ne sont gardés que par leur empreinte, et expirent', async () => {
    const r = await entrer(f.code.Lina);
    expect(await b.val(`select count(*)::int from minijeux_jetons where encode(empreinte, 'hex') = $1`, [r.jeton])).toBe(0);
    await b.db.exec(`update minijeux_jetons set expire_le = now() - interval '1 second' where genre = 'seance'`);
    expect((await b.jeu(() => b.rpc('minijeu_accueil', { p_jeton: r.jeton }))).erreur).toBe('expire');
    expect((await b.jeu(() => b.rpc('minijeu_accueil', { p_jeton: 'x' }))).erreur).toBe('expire');
  });
  it('le jeton de dépôt ajoute des réponses, et ne lit rien', async () => {
    const p = await poste('Lina');
    const { depot, jeton } = p.presents[0];
    const q = p.rep('bring', false, { donne: 'bringed', il_y_a: 3 * 86400 });
    expect(await b.jeu(() => b.rpc('minijeu_deposer', { p_depot: depot, p_reponses: [q] }))).toEqual({ recues: 1, refusees: [] });
    expect((await b.jeu(() => b.rpc('minijeu_deposer', { p_depot: jeton, p_reponses: [q] }))).erreur).toBe('expire');
    expect((await b.jeu(() => b.rpc('minijeu_accueil', { p_jeton: depot }))).erreur).toBe('expire');
    expect((await b.jeu(() => b.rpc('minijeu_partie', { p_jeton: depot, p_place: 1 }))).erreur).toBe('expire');
    expect(await b.val(`select extract(day from now() - fait_le)::int from minijeux_reponses`)).toBe(3);
  });
  it('« changer d’élève » tue la séance, pas le dépôt', async () => {
    const p = await poste('Lina');
    await b.jeu(() => b.rpc('minijeu_sortir', { p_jeton: p.presents[0].jeton }));
    expect((await p.sauve()).Lina.erreur).toBe('expire');
    expect((await b.jeu(() => b.rpc('minijeu_deposer', { p_depot: p.presents[0].depot, p_reponses: [p.rep('bring', true)] }))).recues).toBe(1);
  });
  it('jeu refermé en plein cours : refus « ferme », puis tout repart', async () => {
    const p = (await poste('Tom')).nouvelle();
    await ouvre(PROF_AILLEURS, f.classeAilleurs, false);
    expect((await p.sauve()).Tom.erreur).toBe('ferme');
    await ouvre(PROF_AILLEURS, f.classeAilleurs);
    expect((await p.sauve()).Tom.partie).toBe('gardee');
  });
  it('se reconnecter en boucle ne remplit pas la table', async () => {
    for (let i = 0; i < 35; i++) await entrer(f.code.Lina);
    expect(await nb('minijeux_jetons')).toBe(60);
  });
});

describe('réponses', () => {
  it('un renvoi ne compte pas deux fois', async () => {
    const p = await poste('Lina');
    const q = [p.rep('bring', false), p.rep('go', true)];
    await p.envoie(null, { Lina: { reponses: q } });
    expect((await p.envoie(null, { Lina: { reponses: q } })).Lina.reponses).toEqual({ recues: 2, refusees: [] });
    expect(await nb('minijeux_reponses')).toBe(2);
  });
  it('les mauvaises lignes sont nommées, les bonnes passent', async () => {
    const p = await poste('Lina');
    const mal = [p.rep('inventer', true), p.rep('go', true, { forme: 'futur' }), p.rep('go', true, { juste: 'oui' }), p.rep('go', true, { mode: 'deviné' }), p.rep('go', true, { equipe: 9 })];
    const r = (await p.envoie(null, { Lina: { reponses: [...mal, p.rep('go', false, { donne: 'x'.repeat(90) }), p.rep('check', false, { hors_liste: true })] } })).Lina.reponses;
    expect(r).toEqual({ recues: 2, refusees: mal.map((m) => m.id) });
    expect(await b.val(`select length(donne) from minijeux_reponses where question = 'go'`)).toBe(40);
    expect((await p.envoie(null, { Lina: { reponses: ['n’importe quoi', null, 3] } })).Lina.reponses.recues).toBe(0);
  });
  it('bornes : 200 par envoi, 3 000 par jour', async () => {
    const p = await poste('Lina');
    const lot = (n: number) => Array.from({ length: n }, () => p.rep('go', true));
    expect((await p.envoie(null, { Lina: { reponses: lot(201) } })).Lina.reponses.erreur).toBe('trop_de_reponses');
    for (let i = 0; i < 15; i++) await p.envoie(null, { Lina: { reponses: lot(200) } });
    expect((await p.envoie(null, { Lina: { reponses: lot(1) } })).Lina.reponses.erreur).toBe('limite_du_jour');
    expect(await nb('minijeux_reponses')).toBe(3000);
  });
});

describe('profil', () => {
  it('succès et rencontres s’ajoutent, rien ne se retire ; verbes inconnus ignorés', async () => {
    const p = await poste('Lina');
    await p.envoie(null, { Lina: { succes: ['briefing', 'yoda'], rencontres: ['go', 'inventer'] } });
    await p.envoie(null, { Lina: { succes: ['sabacc', 'DROP TABLE'], rencontres: ['bring'] } });
    const r = (await entrer(f.code.Lina)).accueil.profil;
    expect(Object.keys(r.succes).sort()).toEqual(['briefing', 'sabacc', 'yoda']);
    expect(r.rencontres).toEqual(['bring', 'go']);
  });
  it('deux postes : la copie périmée ne passe pas, les réponses des deux s’additionnent', async () => {
    const un = await poste('Lina'); const deux = await poste('Lina');
    expect((await un.envoie(null, { Lina: { rev: 0, copie: { a: 1 }, reponses: [un.rep('go', true)] } })).Lina).toMatchObject({ rev: 1, perimee: false });
    expect((await deux.envoie(null, { Lina: { rev: 0, copie: { a: 2 }, reponses: [deux.rep('go', true)] } })).Lina).toMatchObject({ rev: 1, perimee: true });
    expect((await entrer(f.code.Lina)).accueil.profil.copie).toEqual({ a: 1 });
    expect(await nb('minijeux_reponses')).toBe(2);
  });
});

describe('parties : les sept situations du plan', () => {
  it('1. Noé joue sur la partie de Lina : elle s’ajoute, les siennes ne bougent pas', async () => {
    await (await poste('Noé')).nouvelle().sauve({ lieu: 'hoth' });
    await (await poste('Lina')).nouvelle().sauve({ lieu: 'bespin' });
    const e = await poste('Lina', 'Noé');
    await e.reprend('Lina');
    const r = await e.sauve({ lieu: 'dagobah' });
    expect([r.Lina.partie, r.Lina.place, r.Noé.partie, r.Noé.place]).toEqual(['gardee', 1, 'gardee', 2]);
    expect(await parties(b, f, 'Noé')).toEqual({ 1: 'hoth', 2: 'dagobah' });
    expect(await parties(b, f, 'Lina')).toEqual({ 1: 'dagobah' });
  });
  it('2 à 4. reprise ensemble, Lina seule plus loin, puis Noé la rattrape', async () => {
    const e = (await poste('Lina', 'Noé')).nouvelle();
    await e.sauve({ lieu: 'tatooine' });
    await e.reprend('Noé'); await e.sauve({ lieu: 'hoth' });
    expect([await parties(b, f, 'Lina'), await parties(b, f, 'Noé')]).toEqual([{ 1: 'hoth' }, { 1: 'hoth' }]);
    const l = await poste('Lina'); await l.reprend('Lina'); await l.sauve({ lieu: 'bespin' });
    expect([await parties(b, f, 'Lina'), await parties(b, f, 'Noé')]).toEqual([{ 1: 'bespin' }, { 1: 'hoth' }]);
    const r = await poste('Lina', 'Noé'); await r.reprend('Lina'); await r.sauve({ lieu: 'dagobah' });
    expect([await parties(b, f, 'Lina'), await parties(b, f, 'Noé')]).toEqual([{ 1: 'dagobah' }, { 1: 'dagobah' }]);
  });
  it('5. ils reprennent la version plus ancienne de Noé : elle s’ajoute chez Lina, qui garde la sienne', async () => {
    const e = (await poste('Lina', 'Noé')).nouvelle();
    await e.sauve({ lieu: 'tatooine' });
    e.part('Noé'); await e.sauve({ lieu: 'bespin' }); // la même séance, sans Noé
    const r = await poste('Lina', 'Noé'); await r.reprend('Noé'); await r.sauve({ lieu: 'hoth' });
    expect(await parties(b, f, 'Lina')).toEqual({ 1: 'bespin', 2: 'hoth' });
    expect(await parties(b, f, 'Noé')).toEqual({ 1: 'hoth' });
  });
  it('6. chacun a continué de son côté : deux parties', async () => {
    const e = (await poste('Lina', 'Noé')).nouvelle(); await e.sauve({ lieu: 'tatooine' });
    for (const [qui, lieu] of [['Lina', 'bespin'], ['Noé', 'hoth']]) { const p = await poste(qui); await p.reprend(qui); await p.sauve({ lieu }); }
    const r = await poste('Lina', 'Noé'); await r.reprend('Lina'); await r.sauve({ lieu: 'dagobah' });
    expect(await parties(b, f, 'Noé')).toEqual({ 1: 'hoth', 2: 'dagobah' });
  });
  it('7. Noé a déjà trois parties : on lui demande, ou il joue sans la garder', async () => {
    for (const lieu of ['yavin', 'hoth', 'bespin']) await (await poste('Noé')).nouvelle().sauve({ lieu });
    const e = (await poste('Lina', 'Noé')).nouvelle();
    const r = await e.sauve({ lieu: 'dagobah' }, { Noé: { reponses: [e.rep('go', true)], succes: ['yoda'] } });
    expect([r.Lina.partie, r.Noé.partie, r.Noé.reponses.recues]).toEqual(['gardee', 'plus_de_place', 1]);
    expect((await e.sauve({}, { Noé: { garder: false } })).Noé.partie).toBe('non_gardee');
    expect(await parties(b, f, 'Noé')).toEqual({ 1: 'yavin', 2: 'hoth', 3: 'bespin' });
    expect((await e.sauve({}, { Noé: { laisser: 2 } })).Noé).toMatchObject({ partie: 'gardee', place: 2 });
    expect((await e.sauve({ lieu: 'etoile' })).Noé).toMatchObject({ partie: 'gardee', place: 2 });
    expect(await parties(b, f, 'Noé')).toEqual({ 1: 'yavin', 2: 'etoile', 3: 'bespin' });
    expect((await entrer(f.code.Noé)).accueil.profil.succes.yoda.equipe).toBe(2);
  });
});

describe('« seulement si c’est la suite »', () => {
  it.each<[string, string, string, boolean]>([
    ['la même, plus loin', 'a1', 'a4', true],
    ['la même, renvoyée', 'a4', 'a4', true],
    ['la même, moins loin', 'a4', 'a1', false],
    ['reprise le lendemain', 'a4', 'a4 b1', true],
    ['reprise d’une copie plus ancienne', 'a9', 'a5 b1', false],
    ['une autre histoire', 'a4', 'c1', false],
    ['deux suites différentes', 'a4 b2', 'a4 c9', false],
    ['même fin, mais un passé différent', 'a9 b1', 'a5 b2', false],
    ['un passé plus court', 'a4 b2', 'a4', false],
    ['plusieurs séances plus tard', 'a4', 'a4 b3 c1', true],
  ])('%s', async (_nom, avant, apres, attendu) => {
    const s = (x: string) => JSON.stringify(x.split(' ').map((y) => [y[0], Number(y.slice(1))]));
    expect(await b.val('select _minijeu_suite($1::jsonb, $2::jsonb)', [s(avant), s(apres)])).toBe(attendu);
  });
});

describe('parties : le reste', () => {
  it('une équipe n’écrit l’état qu’une fois, et les états abandonnés s’effacent', async () => {
    const e = (await poste('Lina', 'Noé', 'Sacha')).nouvelle();
    for (let i = 0; i < 6; i++) await e.sauve({ lieu: `porte ${i}` });
    expect(await nb('minijeux_parties')).toBe(1);
  });
  it('« précédent » : l’état d’avant la dernière séance, qu’on peut reprendre', async () => {
    const p = (await poste('Lina')).nouvelle(); await p.sauve({ lieu: 'yavin' }); await p.sauve({ lieu: 'hoth' });
    await p.reprend('Lina'); await p.sauve({ lieu: 'bespin' }); await p.sauve({ lieu: 'dagobah' });
    expect((await p.reprend('Lina', 1, true)).etat.lieu).toBe('hoth');
    await p.sauve({ lieu: 'tatooine' });
    expect(await parties(b, f, 'Lina')).toEqual({ 1: 'dagobah', 2: 'tatooine' });
  });
  it('renvoi, envoi en retard, même partie sur deux postes', async () => {
    const p = (await poste('Lina')).nouvelle();
    p.etat = { lieu: 'yavin' }; const vieux = p.partie();
    p.etat = { lieu: 'hoth' }; const neuf = p.partie();
    await p.envoie(neuf);
    expect((await p.envoie(neuf)).Lina).toMatchObject({ partie: 'gardee', place: 1 });
    expect((await p.envoie(vieux)).Lina).toMatchObject({ partie: 'deja', place: 1 });
    const un = await poste('Lina'); const deux = await poste('Lina');
    await un.reprend('Lina'); await deux.reprend('Lina');
    await un.sauve({ lieu: 'bespin' }); await deux.sauve({ lieu: 'dagobah' });
    expect(await parties(b, f, 'Lina')).toEqual({ 1: 'bespin', 2: 'dagobah' });
  });
  it('le journal et le nom de pilote ne restent jamais', async () => {
    const p = (await poste('Lina')).nouvelle({ lieu: 'yavin', vars: { nom: 'Kyra', argent: 12 }, journal: { evenements: [] }, pedago: {}, profil: {} });
    await p.sauve();
    expect(await b.val(`select etat from minijeux_parties`)).toEqual({ lieu: 'yavin', vars: { argent: 12 } });
  });
  it('partie mal formée, trop lourde ou qui vole l’identifiant d’une autre : refusée, les réponses passent', async () => {
    const p = (await poste('Lina')).nouvelle(); const bon = p.partie(); await p.envoie(bon);
    const n = (await poste('Noé')).nouvelle();
    const mauvaises: Json[] = [
      { ...n.partie(), id: bon.id }, { ...n.partie(), etat: { gros: 'x'.repeat(70000) } }, { ...n.partie(), seances: [] }, { ...n.partie(), seances: [['a', 1]] },
      { ...n.partie(), seances: [[randomUUID(), 1]] }, { ...n.partie(), id: 'x' }, { id: null },
    ];
    for (const m of mauvaises) {
      const r = (await n.envoie(m, { Noé: { reponses: [n.rep('go', true)] } })).Noé;
      expect([r.partie, r.reponses.recues]).toEqual(['refusee', 1]);
    }
    expect(await parties(b, f, 'Noé')).toEqual({});
  });
  it('la séance expirée d’un élève n’empêche pas les deux autres', async () => {
    const e = (await poste('Lina', 'Noé', 'Tom')).nouvelle();
    await b.jeu(() => b.rpc('minijeu_sortir', { p_jeton: e.presents[1].jeton }));
    const r = await e.sauve();
    expect([r.Lina.partie, r.Noé.erreur, r.Tom.partie]).toEqual(['gardee', 'expire', 'gardee']);
  });
  it('le même élève deux fois, ou quatre élèves : non', async () => {
    const e = (await poste('Lina', 'Noé')).nouvelle(); await e.entre('Lina');
    const r = await b.jeu(() => b.rpc('minijeu_enregistrer', { p_jeu: JEU, p_seance: e.seance, p_eleves: e.presents.map((p) => ({ jeton: p.jeton })), p_partie: null }));
    expect(r.eleves[2].erreur).toBe('deja_la');
    await e.entre('Sacha');
    expect((await b.jeu(() => b.rpc('minijeu_enregistrer', { p_jeu: JEU, p_seance: e.seance, p_eleves: e.presents.map((p) => ({ jeton: p.jeton })), p_partie: null }))).erreur).toBe('demande_invalide');
  });
});

describe('ce qu’un élève sait', () => {
  const etat = async (reponses: (p: Poste) => Json[], jours = 0) => {
    const p = await poste('Lina');
    await p.envoie(null, { Lina: { reponses: reponses(p) } });
    if (jours) await b.db.query(`update minijeux_reponses set fait_le = fait_le - make_interval(days => $1)`, [jours]);
    return (await eleve(PROF_SVT, f.svt.Lina)).formes.find((x: Json) => x.question === 'go')?.etat;
  };
  const J = 86400;
  const tape = (p: Poste, il_y_a: number, plus: Json = {}) => p.rep('go', true, { mode: 'tape', il_y_a, ...plus });
  it.each<[string, string | undefined, (p: Poste) => Json[], number?]>([
    ['choisi juste', 'reconnu', (p) => [p.rep('go', true)]],
    ['faux', 'a_revoir', (p) => [p.rep('go', true, { il_y_a: 9 }), p.rep('go', false)]],
    ['faux puis juste sous la correction', 'a_revoir', (p) => [p.rep('go', false, { il_y_a: 9 }), p.rep('go', true, { apres: true })]],
    ['tapé deux fois le même jour', 'reconnu', (p) => [tape(p, 1), tape(p, 0)]],
    ['tapé deux jours différents', 'su', (p) => [tape(p, 2 * J), tape(p, 0)]],
    ['tapé deux jours, mais avec aide', 'reconnu', (p) => [tape(p, 2 * J, { aide: true }), tape(p, 0)]],
    ['tapé deux jours, mais en équipe', 'reconnu', (p) => [tape(p, 2 * J, { equipe: 2 }), tape(p, 0)]],
    ['su, puis faux en équipe', 'su', (p) => [tape(p, 4 * J), tape(p, 2 * J), p.rep('go', false, { equipe: 2 })]],
    ['su, puis faux seul', 'a_revoir', (p) => [tape(p, 4 * J), tape(p, 2 * J), p.rep('go', false)]],
    ['su, faux, puis retapé une fois', 'reconnu', (p) => [tape(p, 6 * J), tape(p, 4 * J), p.rep('go', false, { il_y_a: 2 * J }), tape(p, 0)]],
    ['su, puis une faute de frappe', 'su', (p) => [tape(p, 4 * J), tape(p, 2 * J), p.rep('go', false, { mode: 'tape', frappe: true })]],
    ['su, puis temps écoulé', 'su', (p) => [tape(p, 4 * J), tape(p, 2 * J), p.rep('go', false, { cause: 'temps' })]],
    ['su, il y a longtemps', 'a_rafraichir', (p) => [tape(p, 4 * J), tape(p, 2 * J)], 40],
    ['rien', undefined, () => []],
  ])('%s → %s', async (_nom, attendu, reponses, jours) => {
    expect(await etat(reponses, jours)).toBe(attendu);
  });
});

describe('le suivi partagé', () => {
  it('les deux professeurs lisent la même chose, le troisième rien', async () => {
    const p = (await poste('Lina')).nouvelle();
    await p.sauve({}, { Lina: { succes: ['briefing'], reponses: [p.rep('bring', false, { donne: 'bringed', mode: 'tape' }), p.rep('bring', false, { donne: 'Bringed', mode: 'tape' }), p.rep('go', true)] } });
    const svt = await classe(PROF_SVT, f.classeSvt); const ang = await classe(PROF_ANGLAIS, f.classeAnglais);
    const anonyme = (l: Json[]) => l.map((e) => ({ ...e, student_id: null })); // chacun a sa propre fiche de l’élève
    const sansId = (x: Json) => ({ ...x, eleves: anonyme(x.eleves), erreurs: anonyme(x.erreurs) });
    expect(sansId(svt)).toEqual(sansId(ang));
    expect(svt.eleves.find((e: Json) => e.pseudo === 'Lina')).toMatchObject({ reponses: 3, rates: 2, a_revoir: 1, reconnu: 1, succes: 1, seances: 1, seances_equipe: 0 });
    expect(svt.eleves.find((e: Json) => e.pseudo === 'Inès')).toMatchObject({ reponses: 0, enregistre: null });
    expect(svt.formes).toEqual([{ question: 'bring', forme: 'preterit', essais: 2, rates: 2, eleves: 1, interroges: 1, erreurs: [{ donne: 'bringed', n: 2 }] }]);
    expect(await eleve(PROF_SVT, f.svt.Lina)).toEqual(await eleve(PROF_ANGLAIS, f.anglais.Lina));
    await expect(classe(PROF_AILLEURS, f.classeSvt)).rejects.toThrow('forbidden');
    await expect(eleve(PROF_AILLEURS, f.svt.Lina)).rejects.toThrow('forbidden');
    await expect(eleve(PROF_ANGLAIS, f.svt.Lina)).rejects.toThrow('forbidden');
  });
  it('dit combien ont été interrogés, ce que chacun écrit, et les erreurs de chacun (118)', async () => {
    const duo = (await poste('Lina', 'Noé')).nouvelle();
    await duo.sauve({}, {
      Lina: { reponses: [duo.rep('go', false, { forme: 'participle', donne: 'went', mode: 'tape' }), duo.rep('cut', true, { mode: 'tape' })] },
      Noé: { reponses: [duo.rep('go', true, { forme: 'participle' }), duo.rep('cut', true), duo.rep('buy', true, { mode: 'tape', aide: true })] },
    });
    const r = await classe(PROF_SVT, f.classeSvt);
    const de = (nom: string) => r.eleves.find((e: Json) => e.pseudo === nom);
    expect(r.formes).toEqual([{ question: 'go', forme: 'participle', essais: 2, rates: 1, eleves: 1, interroges: 2, erreurs: [{ donne: 'went', n: 1 }] }]);
    expect(r.erreurs).toEqual([{ student_id: f.svt.Lina, question: 'go', forme: 'participle', donne: 'went', n: 1 }]);
    // écrire compte, choisir ou écrire avec une aide non
    expect([de('Lina').ecrites, de('Noé').ecrites, de('Inès').ecrites]).toEqual([1, 0, 0]);
    expect(de('Lina').etats.a_revoir).toEqual(['go:participle']);
    expect(de('Lina')).toMatchObject({ seances_periode: 1, equipe_periode: 1, seance: duo.seance });
    expect(de('Noé').seance).toBe(duo.seance);
    expect(de('Inès')).toMatchObject({ etats: {}, seance: null, seances_periode: 0 });
    // la période borne les réponses et les séances, pas l'état des connaissances
    const demain = await b.prof(PROF_SVT, () => b.rpc('minijeu_suivi_classe', { p_jeu: JEU, p_class_id: f.classeSvt, p_depuis: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(demain.formes).toEqual([]); expect(demain.erreurs).toEqual([]);
    expect(demain.eleves.find((e: Json) => e.pseudo === 'Lina')).toMatchObject({ reponses: 0, seances_periode: 0, seances: 1, a_revoir: 1, ecrites: 1 });
  });
  it('un professeur qui n’a jamais ouvert le jeu ne voit rien ; refermé, le suivi reste lisible', async () => {
    await b.db.query(`delete from minijeux_classes where class_id = $1`, [f.classeSvt]);
    await expect(classe(PROF_SVT, f.classeSvt)).rejects.toThrow('forbidden');
    await ouvre(PROF_ANGLAIS, f.classeAnglais, false);
    expect((await classe(PROF_ANGLAIS, f.classeAnglais)).eleves).toHaveLength(4);
  });
  it('en équipe : chaque professeur lit le nom des équipiers qu’il a, les autres sont comptés', async () => {
    const e = (await poste('Lina', 'Noé', 'Tom')).nouvelle();
    await e.sauve({}, { Lina: { reponses: [e.rep('go', true)] } });
    expect((await eleve(PROF_SVT, f.svt.Lina)).seances[0]).toMatchObject({ equipe: 3, avec: ['Noé'], autres: 1, reponses: 1 });
    const tom = await eleve(PROF_AILLEURS, f.ailleurs.Tom);
    expect(tom.seances[0]).toMatchObject({ avec: [], autres: 2, reponses: 0 }); // il a laissé faire les autres : ça se voit
    expect(JSON.stringify(tom)).not.toMatch(/Lina|Noé/);
  });
  it('écarter une séance vaut pour les deux, et se reprend', async () => {
    const p = await poste('Lina'); await p.envoie(null, { Lina: { reponses: [p.rep('go', false)] } });
    const ecarte = (uid: string, id: string, x: boolean) => b.prof(uid, () => b.rpc<number>('minijeu_ecarter', { p_jeu: JEU, p_student_id: id, p_seance: p.seance, p_ecarter: x }));
    await expect(ecarte(PROF_AILLEURS, f.svt.Lina, true)).rejects.toThrow('forbidden');
    expect(await ecarte(PROF_SVT, f.svt.Lina, true)).toBe(1);
    const vu = await eleve(PROF_ANGLAIS, f.anglais.Lina);
    expect([vu.formes, vu.erreurs, vu.seances[0].ecartee]).toEqual([[], [], true]);
    expect(await ecarte(PROF_ANGLAIS, f.anglais.Lina, false)).toBe(1);
    expect((await eleve(PROF_SVT, f.svt.Lina)).formes[0].etat).toBe('a_revoir');
  });
  it('liste de la semaine : celles des deux professeurs se réunissent, jusqu’à leur date', async () => {
    const liste = (uid: string, c: string, q: string[], j: string | null) => b.prof(uid, () => b.rpc('minijeu_liste', { p_jeu: JEU, p_class_id: c, p_questions: q, p_jusqu: j }));
    await liste(PROF_SVT, f.classeSvt, ['go', 'inventer', 'bring'], null); await liste(PROF_ANGLAIS, f.classeAnglais, ['see', 'go'], '2999-01-01');
    expect((await entrer(f.code.Lina)).accueil.liste).toEqual(['bring', 'go', 'see']);
    await liste(PROF_ANGLAIS, f.classeAnglais, ['see'], '2020-01-01');
    expect((await entrer(f.code.Lina)).accueil.liste).toEqual(['bring', 'go']);
    await expect(liste(PROF_SVT, f.classeAnglais, ['go'], null)).rejects.toThrow('forbidden');
  });
  it('la page d’entrée ne montre que mes classes', async () => {
    await (await poste('Lina', 'Tom')).nouvelle().sauve();
    const [j] = await b.prof(PROF_SVT, () => b.rpc<Json[]>('minijeux_mes_jeux'));
    expect(j.questions).toHaveLength(176);
    expect(j.classes).toEqual([expect.objectContaining({ nom: '5e Fictive', ouvert: true, eleves: 4, cette_semaine: 1 })]);
    await expect(ouvre(PROF_SVT, f.classeAnglais)).rejects.toThrow('forbidden');
  });
});

describe('effacement', () => {
  const remplit = async () => { const e = (await poste('Lina', 'Noé')).nouvelle(); await e.sauve({}, { Lina: { reponses: [e.rep('go', true)] }, Noé: { reponses: [e.rep('go', true)] } }); };
  it('un professeur supprime sa classe : l’autre garde tout ; les deux la suppriment : plus rien', async () => {
    await remplit();
    const supprime = (uid: string, id: string) => b.prof(uid, async () => { await b.db.query(`delete from students where class_id = $1`, [id]); await b.db.query(`delete from classes where id = $1`, [id]); });
    await supprime(PROF_SVT, f.classeSvt);
    expect((await eleve(PROF_ANGLAIS, f.anglais.Lina)).formes).toHaveLength(1);
    await supprime(PROF_ANGLAIS, f.classeAnglais);
    for (const t of ['reponses', 'profils', 'mes_parties', 'parties', 'presences', 'jetons']) expect([t, await nb(`minijeux_${t}`)]).toEqual([t, 0]);
  });
  it('un professeur quitte le collège : il perd l’historique partagé, l’autre le garde', async () => {
    await remplit();
    await b.prof(PROF_ANGLAIS, () => b.rpc('remove_school_member', {}));
    expect((await eleve(PROF_ANGLAIS, f.anglais.Lina)).formes).toEqual([]);
    expect((await eleve(PROF_SVT, f.svt.Lina)).formes).toHaveLength(1);
  });
  it('ménage de nuit : jetons finis et états seuls', async () => {
    await remplit();
    await b.db.exec(`update minijeux_jetons set expire_le = now() - interval '1 day' where genre = 'seance';
      insert into minijeux_parties (id, jeu, seances, etat, cree_le) values (gen_random_uuid(), '${JEU}', '[]', '{}', now() - interval '2 days'); select _minijeu_purge();`);
    expect([await nb('minijeux_jetons'), await nb('minijeux_parties')]).toEqual([2, 1]);
  });
});

describe('portes fermées', () => {
  const ELEVE = ['minijeu_accueil', 'minijeu_deposer', 'minijeu_enregistrer', 'minijeu_entrer', 'minijeu_partie', 'minijeu_sortir'];
  const PROF = ['minijeu_ecarter', 'minijeu_liste', 'minijeu_ouvrir', 'minijeu_suivi_classe', 'minijeu_suivi_eleve', 'minijeux_mes_jeux'];
  const ouvertes = async (role: string) => (await b.rows(`select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ 'minijeu' and has_function_privilege($1, oid, 'execute') order by 1`, [role])).map((r) => r.proname);
  it('chaque rôle n’appelle que ses fonctions', async () => {
    expect(await ouvertes('anon')).toEqual(ELEVE);
    expect(await ouvertes('authenticated')).toEqual([...ELEVE, ...PROF].sort());
  });
  it('aucune table ne se lit ni ne s’écrit directement', async () => {
    const tables = (await b.rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname ~ '^minijeux'`)).map((r) => r.relname);
    expect(tables).toHaveLength(8);
    for (const t of tables) {
      await expect(b.jeu(() => b.rows(`select * from ${t}`))).rejects.toThrow('permission denied');
      await expect(b.prof(PROF_SVT, () => b.rows(`select * from ${t}`))).rejects.toThrow('permission denied');
      await expect(b.prof(PROF_SVT, () => b.rows(`delete from ${t}`))).rejects.toThrow('permission denied');
      expect(await b.val(`select relrowsecurity from pg_class where oid = $1::regclass`, [t])).toBe(true);
    }
  });
  it('un compte anonyme n’est pas un professeur', async () => {
    await expect(b.prof(PROF_SVT, () => b.rpc('minijeu_suivi_classe', { p_jeu: JEU, p_class_id: f.classeSvt }), true)).rejects.toThrow('not_authenticated');
    expect(await b.prof(PROF_SVT, () => b.rpc('minijeux_mes_jeux'), true)).toEqual([]);
  });
  it('la migration se rejoue sans rien perdre', async () => {
    await (await poste('Lina')).nouvelle().sauve({ lieu: 'hoth' });
    const { readFileSync } = await import('node:fs');
    for (const m of ['117_minijeux.sql', '118_minijeux_suivi_onglet.sql']) await b.db.exec(readFileSync(new URL(`../../../../supabase-migrations/${m}`, import.meta.url), 'utf8'));
    expect(await parties(b, f, 'Lina')).toEqual({ 1: 'hoth' });
    expect(await ouvertes('anon')).toEqual(ELEVE);
  });
});
