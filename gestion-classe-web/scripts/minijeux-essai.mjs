// Gestion Classe devant une base d'essai : une 4e B inventée qui a joué trois semaines, en mémoire.
// Rien ne touche la vraie base. Sert à regarder l'onglet « Mini-jeux » sans élève réel.
//
//   node scripts/minijeux-essai.mjs [port]        (5198 par défaut)
//   puis, dans un autre terminal :
//   VITE_SUPABASE_URL=http://127.0.0.1:5198 VITE_SUPABASE_ANON_KEY=essai npx vite --port 5196
//   Le faux compte : ranger la réponse de /__compte?prof=svt (ou anglais) dans localStorage['sb-127-auth-token'].
//
// Le serveur n'imite Supabase que pour ce qu'il faut : les fonctions des mini-jeux passent par la vraie
// migration ; les classes et l'emploi du temps sont lus en base ou inventés ; toute autre table est vide.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Base, classeFictive, JEU, PROF_ANGLAIS, PROF_SVT } from '../src/lib/__tests__/minijeuxFictif.ts';

const PORT = Number(process.argv[2]) || 5198;
const PROFS = { svt: PROF_SVT, anglais: PROF_ANGLAIS };
const VERBES = JSON.parse(readFileSync(new URL('../src/lib/minijeux/irregularVerbs.json', import.meta.url), 'utf8'));
const FONCTIONS = new Set(['minijeux_mes_jeux', 'minijeu_ouvrir', 'minijeu_suivi_classe', 'minijeu_suivi_eleve', 'minijeu_ecarter', 'minijeu_liste']);

// Tirage toujours identique : les captures se comparent d'une fois sur l'autre.
let graine = 20270101;
const hasard = () => { graine = (graine * 1664525 + 1013904223) >>> 0; return graine / 2 ** 32; };
const parmi = (liste) => liste[Math.floor(hasard() * liste.length)];

const PRENOMS = ['Adam RO.', 'Amine BE.', 'Anaïs GI.', 'Basile FO.', 'Chloé DU.', 'Clément VI.', 'Élise MA.', 'Emma LU.', 'Farah SA.', 'Gabriel NO.',
  'Hugo PI.', 'Inès MO.', 'Jade PE.', 'Jules CO.', 'Kenza AL.', 'Léo HU.', 'Lina MA.', 'Lou BA.', 'Maël TR.', 'Manon RI.',
  'Nathan GU.', 'Noé BA.', 'Rayan OU.', 'Romane SI.', 'Sacha LE.', 'Théo MI.', 'Yanis KA.', 'Zoé CA.'];
// Chaque élève : part de réponses justes, part de réponses écrites, habitude. Les absents n'ont jamais joué.
const PROFILS = {
  'Sacha LE.': { juste: 0.55, ecrit: 0.1, equipe: true, n: 42 }, 'Inès MO.': { juste: 0.82, ecrit: 0.1, n: 90 },
  'Noé BA.': { juste: 0.45, ecrit: 0.8, ed: true, n: 70 }, 'Jade PE.': { juste: 0.99, ecrit: 0.9, n: 260, solide: true },
  'Rayan OU.': { juste: 0.36, ecrit: 0.5, n: 60 }, 'Maël TR.': { juste: 0.9, ecrit: 0.08, n: 74 },
};
const ABSENTS = new Set(['Clément VI.', 'Kenza AL.', 'Théo MI.']);
const COURANTS = Object.entries(VERBES).filter(([, v]) => v[5] === 1).map(([id]) => id);
const PIEGES = ['bring', 'take', 'think', 'go', 'ride', 'bring', 'take', 'think', 'go'];

const base = await Base.neuve();
const f = await classeFictive(base, PRENOMS);
await base.db.query(`update classes set name = '4e B' where id = $1`, [f.classeSvt]);
await base.db.query(`update classes set name = '4e B' where id = $1`, [f.classeAnglais]);
for (const [uid, noms] of [[PROF_SVT, ['4e A', '4e C', '3e A']], [PROF_ANGLAIS, ['5e C']]]) {
  for (const nom of noms) {
    const [c] = await base.rows(`insert into classes (user_id, name) values ($1, $2) returning id`, [uid, nom]);
    for (let i = 0; i < 24 + noms.indexOf(nom); i += 1) await base.db.query(`insert into students (user_id, class_id, pseudo) values ($1, $2, $3)`, [uid, c.id, `Élève ${i + 1}`]);
  }
}
for (const [uid, c] of [[PROF_SVT, f.classeSvt], [PROF_ANGLAIS, f.classeAnglais]]) {
  await base.prof(uid, () => base.rpc('minijeu_ouvrir', { p_jeu: JEU, p_class_id: c, p_ouvert: true }));
}

const MIN = 60_000, JOUR = 86_400_000, MAINTENANT = Date.now();
const identite = Object.fromEntries((await base.rows(`select pseudo, identity_id from students where class_id = $1`, [f.classeSvt])).map((r) => [r.pseudo, r.identity_id]));

function rate(id, forme, ed) {
  const [b, p, pp] = VERBES[id], bon = forme === 'preterit' ? p : pp;
  const e = b.endsWith('e') ? `${b}d` : `${b}ed`, autre = forme === 'preterit' ? pp[0] : p[0];
  const choix = ed ? [e, e, e, e, b] : forme === 'participle' ? [autre, autre, autre, e, b] : [e, e, e, autre, b];
  return choix.filter((x) => !bon.includes(x))[0] ? parmi(choix.filter((x) => !bon.includes(x))) : null;
}
async function joue(prenom, debut, n, seance, equipe) {
  const p = PROFILS[prenom] || { juste: 0.6 + (prenom.charCodeAt(1) % 7) * 0.05, ecrit: 0.45 };
  const lignes = [];
  for (let i = 0; i < n; i += 1) {
    const q = p.solide ? COURANTS[(i + Math.floor(hasard() * 3)) % Math.min(COURANTS.length, 48)] : hasard() < 0.34 ? parmi(PIEGES) : parmi(COURANTS);
    const forme = PIEGES.includes(q) ? (q === 'take' || q === 'go' ? 'participle' : 'preterit') : parmi(['preterit', 'participle']);
    const ecrit = hasard() < p.ecrit, donne = hasard() < p.juste - (PIEGES.includes(q) && !p.solide ? 0.2 : 0) ? null : rate(q, forme, p.ed);
    lignes.push([identite[prenom], randomUUID(), JEU, seance, q, forme, !donne, donne, ecrit ? 'tape' : 'choisi', equipe, new Date(debut + i * 20_000).toISOString()]);
  }
  for (let i = 0; i < lignes.length; i += 50) {
    const lot = lignes.slice(i, i + 50);
    await base.db.query(`insert into minijeux_reponses (identity_id, id, jeu, seance, question, forme, juste, donne, mode, equipe, fait_le) values ${lot.map((l, k) => `(${l.map((_, j) => `$${k * l.length + j + 1}`).join(',')})`).join(',')}`, lot.flat());
  }
  await base.db.query(`insert into minijeux_presences (jeu, seance, identity_id, equipe, debut, vu_le) values ($1, $2, $3, $4, $5, $6)`,
    [JEU, seance, identite[prenom], equipe, new Date(debut).toISOString(), new Date(debut + n * 20_000).toISOString()]);
  await base.db.query(`insert into minijeux_profils (identity_id, jeu, succes) values ($1, $2, $3) on conflict (identity_id, jeu) do nothing`,
    [identite[prenom], JEU, JSON.stringify(Object.fromEntries(['briefing', 'premier_verbe', 'dix_verbes', 'lexique'].slice(0, 1 + Math.floor(n / 25)).map((s) => [s, { le: new Date(debut).toISOString(), equipe }])))]);
}
// quatre séances : il y a 20, 13, 6 et 3 jours ; quelques équipes
for (const [k, jours] of [20, 13, 6, 3].entries()) {
  const quand = MAINTENANT - jours * JOUR;
  let equipe = null;
  for (const prenom of PRENOMS) {
    const p = PROFILS[prenom];
    if (ABSENTS.has(prenom) || (!p && hasard() < 0.18)) continue;
    const enEquipe = p?.equipe || (!p && hasard() < 0.4);
    if (enEquipe && !equipe) equipe = randomUUID();
    await joue(prenom, quand + Math.floor(hasard() * 20) * MIN, p ? Math.ceil(p.n / 4) : 12 + Math.floor(hasard() * 18), enEquipe ? equipe : randomUUID(), enEquipe ? 2 : 1);
    if (enEquipe && k && hasard() < 0.5) equipe = null;
  }
}
// en ce moment : une équipe, un élève seul, et un autre qui est entré mais dont rien n'arrive
const duo = randomUUID();
for (const [prenom, seance, equipe] of [['Lina MA.', duo, 2], ['Hugo PI.', duo, 2], ['Zoé CA.', randomUUID(), 1]]) await joue(prenom, MAINTENANT - 6 * MIN, 12, seance, equipe);
await base.db.query(`insert into minijeux_jetons (empreinte, genre, jeu, identity_id, cree_le, expire_le) values (sha256('essai'), 'seance', $1, $2, now() - interval '14 minutes', now() + interval '5 hours')`, [JEU, identite['Yanis KA.']]);

// Emploi du temps inventé : un cours passé il y a 14 jours, le prochain dans 3 jours.
const cours = (jours, h) => { const d = new Date(MAINTENANT + jours * JOUR); d.setHours(h, 0, 0, 0); return { starts_at: d.toISOString(), ends_at: new Date(+d + 55 * MIN).toISOString() }; };
const emploi = [cours(-14, 10), cours(3, 10), cours(7, 10)].map((c, i) => ({ id: `c${i}`, kind: 'lesson', ...c, label: '4e B', class_label: '4e B', subject: null, room: null, status: 'normal' }));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function compte(uid) {
  const exp = Math.floor(Date.now() / 1000) + 86_400, email = 'prof@exemple.test';
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z', is_anonymous: false };
  return { access_token: `${b64({ alg: 'none' })}.${b64({ sub: uid, exp, role: 'authenticated', email })}.x`, token_type: 'bearer', expires_in: 86_400, expires_at: exp, refresh_token: uid, user };
}
const quiParle = (req) => { try { return JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url')).sub; } catch { return null; } };

let file = Promise.resolve();                         // une seule connexion : chacun son tour
const tour = (fn) => { const p = file.then(fn); file = p.catch(() => {}); return p; };
const panne = { coupe: false };

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', '*');
  if (req.method === 'OPTIONS') return res.end();
  const url = new URL(req.url, 'http://x');
  let corps = '';
  for await (const c of req) corps += c;
  const rend = (code, x) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(x === undefined ? '' : JSON.stringify(x)); };
  try {
    if (url.pathname === '/__compte') return rend(200, compte(PROFS[url.searchParams.get('prof')] || PROF_SVT));
    if (url.pathname === '/__essai') { const a = JSON.parse(corps || '{}'); if ('coupe' in a) panne.coupe = a.coupe; return rend(200, a.sql ? await tour(() => base.rows(a.sql)) : panne); }
    if (url.pathname.startsWith('/auth/v1/user')) return rend(200, compte(quiParle(req) || PROF_SVT).user);
    if (url.pathname.startsWith('/auth/v1/token')) return rend(200, compte(JSON.parse(corps || '{}').refresh_token || PROF_SVT));
    const uid = quiParle(req);
    const rpc = url.pathname.split('/rest/v1/rpc/')[1];
    if (rpc) {
      if (!FONCTIONS.has(rpc)) return rend(200, null);
      if (panne.coupe) return req.socket.destroy();
      return rend(200, await tour(() => base.prof(uid, () => base.rpc(rpc, JSON.parse(corps || '{}')))));
    }
    const table = url.pathname.split('/rest/v1/')[1];
    if (table && req.method === 'GET') {
      const une = (req.headers.accept || '').includes('vnd.pgrst.object');
      let lignes = [];
      if (table === 'classes') lignes = await tour(() => base.rows(`select * from classes where user_id = $1 order by name`, [uid]));
      if (table === 'timetable_entries') lignes = emploi;
      return une ? (lignes[0] ? rend(200, lignes[0]) : rend(406, { code: 'PGRST116', message: 'aucune ligne' })) : rend(200, lignes);
    }
    return rend(req.method === 'GET' ? 404 : 201, req.method === 'GET' ? {} : []);
  } catch (e) { return rend(400, { message: String(e.message || e) }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Base d'essai : http://127.0.0.1:${PORT} `));
