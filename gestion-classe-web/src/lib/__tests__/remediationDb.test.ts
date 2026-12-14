import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveToken, evalView, tokenHash } from '../../../../supabase/functions/eval-eleve/logic';

// Migrations 108 (QR code personnel de la fiche de correction, lot 1) et 112 (bonus d'entraînement) essayées dans une vraie base
// PostgreSQL en mémoire (PGlite) : rien ne touche la production. Le socle (fixtures/socle-espace-eleve.sql)
// reprend les colonnes utiles ; get_student_grades, resolve_student_code et is_real_account sont lues
// dans leurs fichiers de migration, identiques à la production.

const SECRET = 'secret-de-test-assez-long-pour-hmac-0123456789';
const TEACHER_A = '0000000a-0000-4000-8000-000000000001';
const TEACHER_B = '0000000b-0000-4000-8000-000000000002';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** L'instruction `create or replace function public.<name>(` d'un fichier de migration, jusqu'à son `;`. */
function functionSql(file: string, name: string): string {
  const sql = read(`../../../../supabase-migrations/${file}`);
  const start = sql.search(new RegExp(`create or replace function public\\.${name}\\(`, 'i'));
  if (start < 0) throw new Error(`${name} absente de ${file}`);
  const tag = /\bas\s+(\$[a-z_]*\$)/i.exec(sql.slice(start));
  if (!tag) throw new Error(`corps de ${name} introuvable`);
  const bodyStart = start + tag.index + tag[0].length;
  const end = sql.indexOf(tag[1], bodyStart);
  return `${sql.slice(start, sql.indexOf(';', end) + 1)}\n`;
}

const exemple = read('./fixtures/remediation-exemple.json');

let db: PGlite;
let codeSeq = 100000;

/** Exécute en tant que professeur connecté (ou session anonyme), sous la sécurité par ligne. */
async function asUser<T>(uid: string | null, fn: () => Promise<T>, opts: { anonymous?: boolean; role?: 'authenticated' | 'anon' } = {}): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [
    uid ?? '', JSON.stringify(uid ? { sub: uid, is_anonymous: opts.anonymous ?? false } : {}),
  ]);
  await db.exec(`set role ${opts.role ?? 'authenticated'}`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`);
  }
}

/** Exécute avec la clé de service, comme la fonction serveur eval-eleve. */
async function asService<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role service_role');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}

const one = async <T>(sql: string, params: unknown[] = []): Promise<T> => (await db.query<T>(sql, params)).rows[0];

interface Scenario { teacher: string; classId: string; otherClassId: string; studentId: string; code: string; assessmentId: string; seriesId: string }

interface ScenarioOptions {
  teacher?: string;
  published?: boolean;
  withheld?: boolean;
  /** null : pas de note ; false : brouillon ; true : validée */
  validated?: boolean | null;
  tabOpen?: boolean;
  witness?: boolean;
  correctionBoard?: boolean;
  subjectVersion?: string | null;
}

/** Une classe, un élève, une éval (avec sa série) d'un professeur, réglées comme demandé. */
async function scenario(o: ScenarioOptions = {}): Promise<Scenario> {
  const teacher = o.teacher ?? TEACHER_A;
  const code = String(codeSeq++);
  const classId = (await one<{ id: string }>(`insert into classes (user_id) values ($1) returning id`, [teacher])).id;
  const otherClassId = (await one<{ id: string }>(`insert into classes (user_id) values ($1) returning id`, [teacher])).id;
  await db.query(`insert into class_student_tabs (class_id, user_id, show_grades) values ($1, $2, $3)`, [classId, teacher, o.tabOpen ?? true]);
  const studentId = (await one<{ id: string }>(
    `insert into students (user_id, pseudo, class_id, student_code, is_witness) values ($1, 'Lina B.', $2, $3, $4) returning id`,
    [teacher, classId, code, o.witness ?? false],
  )).id;
  const seriesId = (await one<{ id: string }>(`insert into assessment_series (user_id) values ($1) returning id`, [teacher])).id;
  const assessmentId = (await one<{ id: string }>(
    `insert into written_assessments (user_id, class_id, name, date, period, published_to_students, corrections_withheld, correction_path, series_id, library_correction_board_id)
     values ($1, $2, 'Évaluation d''essai', '2026-12-01', 1, $3, $4, 'corrige.pdf', $5, $6) returning id`,
    [teacher, classId, o.published ?? true, o.withheld ?? false, seriesId, o.correctionBoard ? '0000c000-0000-4000-8000-00000000c0c0' : null],
  )).id;
  if (o.validated !== null) {
    await db.query(
      `insert into assessment_grades (user_id, assessment_id, student_id, grade, grade_raw, comment, details, is_validated, subject_version)
       values ($1, $2, $3, 12, 12, 'Bien', '[{"q":"Q1","points":2}]', $4, $5)`,
      [teacher, assessmentId, studentId, o.validated ?? true, o.subjectVersion ?? null],
    );
  }
  return { teacher, classId, otherClassId, studentId, code, assessmentId, seriesId };
}

interface Release { listed: boolean; grade_visible: boolean; corrections_visible: boolean; details_visible: boolean }
const release = (s: Scenario) => one<Release>(`select * from _assessment_release($1, $2)`, [s.assessmentId, s.studentId]);

/** Ce que rend la base pour un jeton, avec la clé de service. */
async function rawGet(token: string): Promise<unknown> {
  const hash = await tokenHash(token);
  return (await asService(() => one<{ r: unknown }>(`select _eval_link_get($1) as r`, [hash]))).r;
}

/** Enregistre réellement le lien (empreinte du jeton) et rend le jeton. */
async function link(s: Scenario, days = 60): Promise<string> {
  const issued = await asService(() => one<{ r: { generation: number; students: string[] } | null }>(
    `select _eval_links_issue($1, $2, $3) as r`, [s.teacher, s.assessmentId, [s.studentId]],
  ));
  if (!issued.r) throw new Error('éval refusée');
  const token = await deriveToken(SECRET, s.assessmentId, s.studentId, issued.r.generation);
  const hash = await tokenHash(token);
  const stored = await asService(() => one<{ r: unknown }>(`select _eval_links_store($1, $2, $3, $4, $5) as r`, [
    s.teacher, s.assessmentId, issued.r!.generation, JSON.stringify([{ student_id: s.studentId, token_hash: hash }]), days,
  ]));
  if (!stored.r) throw new Error('liens refusés');
  return token;
}

async function addSet(s: Scenario, extra: { level?: 'assessment' | 'series'; version?: string | null; open?: boolean; definition?: string } = {}): Promise<void> {
  await db.query(
    `insert into remediation_sets (user_id, assessment_id, series_id, subject_version, definition, open_to_students) values ($1, $2, $3, $4, $5::jsonb, $6)`,
    [s.teacher, extra.level === 'series' ? null : s.assessmentId, extra.level === 'series' ? s.seriesId : null, extra.version ?? null, extra.definition ?? exemple, extra.open ?? true],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(read('./fixtures/socle-espace-eleve.sql'));
  await db.exec(functionSql('096_school_join_approval.sql', 'is_real_account'));
  await db.exec(functionSql('094_student_code_throttle.sql', 'resolve_student_code'));
  await db.exec(functionSql('093_assessment_activity_and_raise_only.sql', 'get_student_grades'));
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [TEACHER_A, TEACHER_B]);
  await db.exec(read('../../../../supabase-migrations/108_remediation_qr.sql'));
  await db.exec(read('../../../../supabase-migrations/112_training_bonus.sql'));
}, 60_000);

describe('les migrations 108 et 112', () => {
  it('se rejouent sans erreur', async () => {
    await db.exec(read('../../../../supabase-migrations/108_remediation_qr.sql'));
    await db.exec(read('../../../../supabase-migrations/112_training_bonus.sql'));
  });
});

describe('_assessment_release : les verrous de l\'espace élève', () => {
  it('rend chaque niveau', async () => {
    expect(await release(await scenario({ published: false }))).toEqual({ listed: false, grade_visible: false, corrections_visible: false, details_visible: false });
    expect(await release(await scenario({ validated: false, withheld: true }))).toEqual({ listed: true, grade_visible: false, corrections_visible: false, details_visible: false });
    expect(await release(await scenario({ validated: true, withheld: true }))).toEqual({ listed: true, grade_visible: true, corrections_visible: false, details_visible: false });
    expect(await release(await scenario({ validated: false }))).toEqual({ listed: true, grade_visible: false, corrections_visible: true, details_visible: false });
    expect(await release(await scenario({ validated: true }))).toEqual({ listed: true, grade_visible: true, corrections_visible: true, details_visible: true });
    expect(await release(await scenario({ tabOpen: false }))).toEqual({ listed: false, grade_visible: false, corrections_visible: false, details_visible: false });
    // L'élève témoin du professeur voit son onglet Notes même fermé
    expect((await release(await scenario({ tabOpen: false, witness: true }))).listed).toBe(true);
  });

  it('dit exactement la même chose que get_student_grades, sur tous les cas', async () => {
    const cases: { label: string; s: Scenario }[] = [];
    for (const published of [true, false]) {
      for (const withheld of [true, false]) {
        for (const validated of [null, false, true] as const) {
          for (const tabOpen of [true, false]) {
            for (const witness of [true, false]) {
              cases.push({ label: JSON.stringify({ published, withheld, validated, tabOpen, witness }), s: await scenario({ published, withheld, validated, tabOpen, witness }) });
            }
          }
        }
      }
    }
    const deletedStudent = await scenario();
    await db.query(`update students set is_deleted = true where id = $1`, [deletedStudent.studentId]);
    const deletedClass = await scenario();
    await db.query(`update classes set is_deleted = true where id = $1`, [deletedClass.classId]);
    const moved = await scenario();
    await db.query(`update students set class_id = $2 where id = $1`, [moved.studentId, moved.otherClassId]);
    await db.query(`insert into class_student_tabs (class_id, user_id, show_grades) values ($1, $2, true)`, [moved.otherClassId, moved.teacher]);
    const deletedAssessment = await scenario();
    await db.query(`update written_assessments set is_deleted = true where id = $1`, [deletedAssessment.assessmentId]);
    cases.push(
      { label: 'élève supprimé', s: deletedStudent },
      { label: 'classe supprimée', s: deletedClass },
      { label: 'élève changé de classe', s: moved },
      { label: 'éval supprimée', s: deletedAssessment },
    );

    for (const { label, s } of cases) {
      const r = await release(s);
      const grades = (await one<{ g: { assessments?: Record<string, unknown>[] } }>(`select get_student_grades($1, $2) as g`, [s.code, s.studentId])).g;
      const row = (grades.assessments ?? []).find((a) => a.id === s.assessmentId);
      const expected = row
        ? {
            listed: true,
            grade_visible: row.grade !== null,
            corrections_visible: row.corrections_withheld === false && row.has_correction === true,
            details_visible: row.details !== null,
          }
        : { listed: false, grade_visible: false, corrections_visible: false, details_visible: false };
      expect(r, label).toEqual(expected);
    }
    expect(cases.length).toBe(52);
  });
});

describe('_eval_link_get : la page du QR', () => {
  it('jeton inconnu, mal formé, expiré, coupé, éval ou élève supprimé, élève changé de classe : une seule réponse neutre', async () => {
    const answers: unknown[] = [];

    answers.push(await rawGet('AAAAAAAAAAAAAAAAAAAA'));
    answers.push((await asService(() => one<{ r: unknown }>(`select _eval_link_get('pas-une-empreinte') as r`))).r);
    answers.push((await asService(() => one<{ r: unknown }>(`select _eval_link_get(null) as r`))).r);

    const expired = await scenario();
    const tExpired = await link(expired);
    await db.query(`update assessment_student_links set expires_at = now() - interval '1 minute' where student_id = $1`, [expired.studentId]);
    answers.push(await rawGet(tExpired));

    const cut = await scenario();
    const tOld = await link(cut);
    expect((await rawGet(tOld) as { state: string }).state).toBe('open');
    await asService(() => db.query(`select _eval_links_revoke($1, $2)`, [cut.teacher, cut.assessmentId]));
    answers.push(await rawGet(tOld));
    // Les liens de la nouvelle génération marchent, et ne sont pas les anciens
    const tNew = await link(cut);
    expect(tNew).not.toBe(tOld);
    expect((await rawGet(tNew) as { state: string }).state).toBe('open');
    answers.push(await rawGet(tOld));

    // Une ligne d'une ancienne génération restée en base (coupure interrompue) ne répond pas non plus
    const stale = await scenario();
    const tStale = await link(stale);
    await db.query(`update assessment_link_generations set generation = generation + 1 where assessment_id = $1`, [stale.assessmentId]);
    answers.push(await rawGet(tStale));

    const goneAssessment = await scenario();
    const tGoneA = await link(goneAssessment);
    await db.query(`update written_assessments set is_deleted = true where id = $1`, [goneAssessment.assessmentId]);
    answers.push(await rawGet(tGoneA));

    const goneStudent = await scenario();
    const tGoneS = await link(goneStudent);
    await db.query(`update students set is_deleted = true where id = $1`, [goneStudent.studentId]);
    answers.push(await rawGet(tGoneS));

    const moved = await scenario();
    const tMoved = await link(moved);
    await db.query(`update students set class_id = $2 where id = $1`, [moved.studentId, moved.otherClassId]);
    answers.push(await rawGet(tMoved));

    for (const a of answers) expect(a).toEqual({ state: 'expired' });
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(new Set(answers.map((a) => JSON.stringify(evalView(a)))).size).toBe(1);
  });

  it('lien valable mais éval verrouillée : « pas encore disponible », sans rien d\'autre', async () => {
    for (const o of [{ published: false }, { withheld: true }, { tabOpen: false }] as ScenarioOptions[]) {
      const s = await scenario(o);
      await addSet(s);
      expect(await rawGet(await link(s)), JSON.stringify(o)).toEqual({ state: 'pending' });
    }
  });

  it('ouvert : le prénom, l\'éval, la correction et les priorités, jamais la note', async () => {
    const s = await scenario({ validated: true, correctionBoard: true });
    await addSet(s);
    await db.query(`insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, $3, '{absorption,organes}', 'claude')`, [s.assessmentId, s.studentId, s.teacher]);
    const raw = await rawGet(await link(s));
    expect(JSON.stringify(raw)).not.toMatch(/"grade|"details|"comment|Bien|"points":2/);
    const view = evalView(raw);
    expect(view.state).toBe('open');
    if (view.state !== 'open') return;
    expect(view.prenom).toBe('Lina');
    expect(view.evaluation).toEqual({ nom: 'Évaluation d\'essai', date: '2026-12-01' });
    expect(view.correction).toBe(true);
    expect(view.remediation?.priorites).toEqual(['absorption', 'organes']);
    expect(view.remediation?.trie).toBe(true);
    expect(view.remediation?.soucis).toHaveLength(4);
  });

  it('une note encore en brouillon (renvoi des notes après impression) ne ferme pas la page', async () => {
    const s = await scenario({ validated: false });
    expect((await rawGet(await link(s)) as { state: string }).state).toBe('open');
  });

  it('exercices non ouverts aux élèves : la page s\'ouvre sans eux', async () => {
    const s = await scenario();
    await addSet(s, { open: false });
    await db.query(`insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, $3, '{organes}', 'claude')`, [s.assessmentId, s.studentId, s.teacher]);
    const raw = await rawGet(await link(s)) as Record<string, unknown>;
    expect(raw.state).toBe('open');
    expect(raw.remediation).toBeNull();
    expect(raw.has_correction).toBe(false);
  });

  it('sans liste de priorités : tous les exercices, sans tri', async () => {
    const s = await scenario();
    await addSet(s);
    const view = evalView(await rawGet(await link(s)));
    expect(view.state === 'open' && view.remediation).toMatchObject({ priorites: [], trie: false });
  });

  it('la définition de l\'éval l\'emporte sur celle de la série, une version de sujet sur « toutes »', async () => {
    const def = (titre: string) => JSON.stringify({ v: 1, soucis: [{ cle: 'un', titre, competence: 'C', exercices: [] }] });
    const titleOf = async (s: Scenario) => {
      const view = evalView(await rawGet(await link(s)));
      return view.state === 'open' ? view.remediation?.soucis[0]?.titre : null;
    };

    const s1 = await scenario({ subjectVersion: 'B' });
    await addSet(s1, { level: 'series', definition: def('série') });
    expect(await titleOf(s1)).toBe('série');
    await addSet(s1, { level: 'assessment', definition: def('éval') });
    expect(await titleOf(s1)).toBe('éval');
    await addSet(s1, { level: 'assessment', version: 'B', definition: def('éval, sujet B') });
    expect(await titleOf(s1)).toBe('éval, sujet B');

    // Un élève qui a eu le sujet A garde la définition « toutes versions »
    const s2 = await scenario({ subjectVersion: 'A' });
    await addSet(s2, { level: 'assessment', definition: def('toutes') });
    await addSet(s2, { level: 'assessment', version: 'B', definition: def('sujet B') });
    expect(await titleOf(s2)).toBe('toutes');
  });
});

describe('création des liens par la fonction serveur', () => {
  it('ne crée rien pour l\'éval d\'un autre professeur', async () => {
    const s = await scenario();
    expect((await asService(() => one<{ r: unknown }>(`select _eval_links_issue($1, $2, null) as r`, [TEACHER_B, s.assessmentId]))).r).toBeNull();
    expect((await asService(() => one<{ r: unknown }>(`select _eval_links_revoke($1, $2) as r`, [TEACHER_B, s.assessmentId]))).r).toBeNull();
    expect((await asService(() => one<{ r: unknown }>(`select _eval_links_store($1, $2, 1, '[]'::jsonb, 60) as r`, [TEACHER_B, s.assessmentId]))).r).toBeNull();
  });

  it('ne retient que les élèves non supprimés de la classe de l\'éval', async () => {
    const s = await scenario();
    const second = (await one<{ id: string }>(`insert into students (user_id, pseudo, class_id) values ($1, 'Noé K.', $2) returning id`, [s.teacher, s.classId])).id;
    const removed = (await one<{ id: string }>(`insert into students (user_id, pseudo, class_id, is_deleted) values ($1, 'Ana P.', $2, true) returning id`, [s.teacher, s.classId])).id;
    const elsewhere = (await one<{ id: string }>(`insert into students (user_id, pseudo, class_id) values ($1, 'Tom R.', $2) returning id`, [s.teacher, s.otherClassId])).id;
    const all = (await asService(() => one<{ r: { generation: number; students: string[] } }>(`select _eval_links_issue($1, $2, null) as r`, [s.teacher, s.assessmentId]))).r;
    expect(all.generation).toBe(1);
    expect([...all.students].sort()).toEqual([s.studentId, second].sort());
    const some = (await asService(() => one<{ r: { students: string[] } }>(`select _eval_links_issue($1, $2, $3) as r`, [s.teacher, s.assessmentId, [second, removed, elsewhere]]))).r;
    expect(some.students).toEqual([second]);

    // Une empreinte envoyée pour un élève hors de la classe est ignorée
    const stored = (await asService(() => one<{ r: { student_id: string }[] }>(`select _eval_links_store($1, $2, 1, $3, 60) as r`, [
      s.teacher, s.assessmentId, JSON.stringify([{ student_id: elsewhere, token_hash: 'a'.repeat(64) }, { student_id: second, token_hash: 'b'.repeat(64) }]),
    ]))).r;
    expect(stored.map((l) => l.student_id)).toEqual([second]);
  });

  it('réimprimer garde le même lien et ne raccourcit jamais son expiration', async () => {
    const s = await scenario();
    const t1 = await link(s, 60);
    const first = await one<{ created_at: string; expires_at: string; token_hash: string }>(`select created_at, expires_at, token_hash from assessment_student_links where student_id = $1`, [s.studentId]);
    const t2 = await link(s, 10);
    expect(t2).toBe(t1);
    const second = await one<{ created_at: string; expires_at: string; token_hash: string }>(`select created_at, expires_at, token_hash from assessment_student_links where student_id = $1`, [s.studentId]);
    expect(second).toEqual(first);
    await link(s, 90);
    const third = await one<{ expires_at: string }>(`select expires_at from assessment_student_links where student_id = $1`, [s.studentId]);
    expect(new Date(third.expires_at).getTime()).toBeGreaterThan(new Date(first.expires_at).getTime());
    const days = (new Date(first.expires_at).getTime() - new Date(first.created_at).getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(60);
  });

  it('refuse d\'écrire des liens d\'une génération coupée entre-temps, et une durée hors limites', async () => {
    const s = await scenario();
    await asService(() => db.query(`select _eval_links_issue($1, $2, null)`, [s.teacher, s.assessmentId]));
    await asService(() => db.query(`select _eval_links_revoke($1, $2)`, [s.teacher, s.assessmentId]));
    const r = await asService(() => one<{ r: unknown }>(`select _eval_links_store($1, $2, 1, $3, 60) as r`, [
      s.teacher, s.assessmentId, JSON.stringify([{ student_id: s.studentId, token_hash: 'c'.repeat(64) }]),
    ]));
    expect(r.r).toBeNull();
    await expect(asService(() => db.query(`select _eval_links_store($1, $2, 2, '[]'::jsonb, 0)`, [s.teacher, s.assessmentId]))).rejects.toThrow();
    await expect(asService(() => db.query(`select _eval_links_store($1, $2, 2, '[]'::jsonb, 366)`, [s.teacher, s.assessmentId]))).rejects.toThrow();
  });
});

describe('sécurité par ligne : six enseignants dans la même base', () => {
  it('un professeur ne voit pas les liens, définitions, priorités ni générations d\'un autre', async () => {
    const s = await scenario({ teacher: TEACHER_A });
    await link(s);
    await addSet(s);
    await db.query(`insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, $3, '{organes}', 'claude')`, [s.assessmentId, s.studentId, s.teacher]);
    await db.query(`insert into remediation_progress (assessment_id, student_id, user_id, exercise_id, done, best_score) values ($1, $2, $3, 'organes-1', true, 1)`, [s.assessmentId, s.studentId, s.teacher]);

    const count = async (table: string) => Number((await one<{ n: number }>(`select count(*)::int as n from ${table} where assessment_id = $1`, [s.assessmentId])).n);
    for (const table of ['assessment_student_links', 'assessment_link_generations', 'remediation_sets', 'remediation_assignments', 'remediation_progress']) {
      expect(await asUser(TEACHER_B, () => count(table)), `${table} vu par B`).toBe(0);
      expect(await asUser(TEACHER_A, () => count(table)), `${table} vu par A`).toBe(1);
    }
  });

  it('sans compte : aucune lecture', async () => {
    for (const table of ['assessment_student_links', 'assessment_link_generations', 'remediation_sets', 'remediation_assignments', 'remediation_progress']) {
      await expect(asUser(null, () => db.query(`select 1 from ${table}`), { role: 'anon' }), table).rejects.toThrow(/permission denied/);
    }
  });

  it('un professeur ne peut ni écrire un lien, ni toucher à la génération, ni écrire un suivi', async () => {
    const s = await scenario();
    await expect(asUser(TEACHER_A, () => db.query(
      `insert into assessment_student_links (user_id, assessment_id, student_id, token_hash, generation, expires_at) values ($1, $2, $3, $4, 1, now() + interval '1 day')`,
      [TEACHER_A, s.assessmentId, s.studentId, 'd'.repeat(64)],
    ))).rejects.toThrow(/permission denied/);
    await expect(asUser(TEACHER_A, () => db.query(`insert into assessment_link_generations (assessment_id, user_id) values ($1, $2)`, [s.assessmentId, TEACHER_A])))
      .rejects.toThrow(/permission denied/);
    await expect(asUser(TEACHER_A, () => db.query(
      `insert into remediation_progress (assessment_id, student_id, user_id, exercise_id) values ($1, $2, $3, 'organes-1')`, [s.assessmentId, s.studentId, TEACHER_A],
    ))).rejects.toThrow(/permission denied/);
  });

  it('les fonctions de la fonction serveur sont fermées aux comptes et aux visiteurs', async () => {
    const calls = [
      `select _eval_link_get('${'e'.repeat(64)}')`,
      `select * from _assessment_release('${TEACHER_A}', '${TEACHER_A}')`,
      `select _eval_links_issue('${TEACHER_A}', '${TEACHER_A}', null)`,
      `select _eval_links_revoke('${TEACHER_A}', '${TEACHER_A}')`,
      `select _eval_links_store('${TEACHER_A}', '${TEACHER_A}', 1, '[]'::jsonb, 60)`,
    ];
    for (const sql of calls) {
      await expect(asUser(TEACHER_A, () => db.query(sql)), sql).rejects.toThrow(/permission denied/);
      await expect(asUser(null, () => db.query(sql), { role: 'anon' }), sql).rejects.toThrow(/permission denied/);
    }
  });

  it('définitions et priorités : seulement pour ses évals et ses élèves, et pas depuis une session anonyme', async () => {
    const a = await scenario({ teacher: TEACHER_A });
    const b = await scenario({ teacher: TEACHER_B });
    const insertSet = (owner: string, assessmentId: string) => db.query(
      `insert into remediation_sets (user_id, assessment_id, definition) values ($1, $2, $3::jsonb)`, [owner, assessmentId, exemple],
    );
    await expect(asUser(TEACHER_B, () => insertSet(TEACHER_B, a.assessmentId))).rejects.toThrow(/row-level security/);
    await expect(asUser(TEACHER_A, () => insertSet(TEACHER_A, a.assessmentId), { anonymous: true })).rejects.toThrow(/row-level security/);
    await asUser(TEACHER_A, () => insertSet(TEACHER_A, a.assessmentId));

    const insertAssignment = (assessmentId: string, studentId: string) => db.query(
      `insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, auth.uid(), '{organes}', 'prof')`, [assessmentId, studentId],
    );
    await expect(asUser(TEACHER_A, () => insertAssignment(b.assessmentId, b.studentId))).rejects.toThrow(/row-level security/);
    await expect(asUser(TEACHER_A, () => insertAssignment(a.assessmentId, b.studentId))).rejects.toThrow(/row-level security/);
    await asUser(TEACHER_A, () => insertAssignment(a.assessmentId, a.studentId));
    // Et B ne peut pas modifier ce qu'a écrit A
    const changed = await asUser(TEACHER_B, () => db.query(`update remediation_assignments set soucis = '{}' where assessment_id = $1`, [a.assessmentId]));
    expect(changed.affectedRows ?? 0).toBe(0);
  });

  it('contrôle la forme des priorités et des définitions', async () => {
    const s = await scenario();
    const assign = (soucis: string) => db.query(
      `insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, $3, $4::text[], 'claude')
       on conflict (assessment_id, student_id) do update set soucis = excluded.soucis`, [s.assessmentId, s.studentId, s.teacher, soucis],
    );
    await assign('{organes,absorption,plus-loin}');
    await assign('{}');
    for (const bad of ['{a,b,c,d}', '{organes,organes}', '{Organes}', '{"deux mots"}', '{""}', '{organes,NULL}']) {
      await expect(assign(bad), bad).rejects.toThrow(/check constraint/);
    }
    await expect(db.query(`insert into remediation_assignments (assessment_id, student_id, user_id, soucis, source) values ($1, $2, $3, '{}', 'autre')
      on conflict (assessment_id, student_id) do update set source = excluded.source`, [s.assessmentId, s.studentId, s.teacher])).rejects.toThrow(/check constraint/);

    const set = (assessmentId: string | null, seriesId: string | null, definition: string) => db.query(
      `insert into remediation_sets (user_id, assessment_id, series_id, definition) values ($1, $2, $3, $4::jsonb)`, [s.teacher, assessmentId, seriesId, definition],
    );
    await expect(set(s.assessmentId, s.seriesId, exemple)).rejects.toThrow(/check constraint/);
    await expect(set(null, null, exemple)).rejects.toThrow(/check constraint/);
    await expect(set(s.assessmentId, null, '{"v":2,"soucis":[]}')).rejects.toThrow(/check constraint/);
    await expect(set(s.assessmentId, null, '{"v":1}')).rejects.toThrow(/check constraint/);
    await expect(set(s.assessmentId, null, '{"soucis":[]}')).rejects.toThrow(/check constraint/);
    await expect(set(s.assessmentId, null, '[1]')).rejects.toThrow(/check constraint/);
    await set(s.assessmentId, null, exemple);
    await expect(set(s.assessmentId, null, exemple)).rejects.toThrow(/duplicate key/);
  });
});

describe('bonus d\'entraînement (112)', () => {
  const setBonus = (s: Scenario, points: number, source = 'auto') => db.query(
    `insert into training_bonuses (assessment_id, student_id, user_id, points, source) values ($1, $2, $3, $4, $5)
     on conflict (assessment_id, student_id) do update set points = excluded.points, source = excluded.source`,
    [s.assessmentId, s.studentId, s.teacher, points, source],
  );
  const bonusSeen = async (s: Scenario) => {
    const g = (await one<{ g: { assessments?: Record<string, unknown>[] } }>(`select get_student_grades($1, $2) as g`, [s.code, s.studentId])).g;
    return (g.assessments ?? []).find((a) => a.id === s.assessmentId)?.training_bonus;
  };

  it('l\'espace élève reçoit le bonus avec la note validée, jamais avec un brouillon', async () => {
    const s = await scenario();
    expect(await bonusSeen(s)).toBe(0);
    await setBonus(s, 1.5);
    expect(await bonusSeen(s)).toBe(1.5);
    const draft = await scenario({ validated: false });
    await setBonus(draft, 1);
    expect(await bonusSeen(draft)).toBeNull();
    // Un bonus écrit pour un autre professeur que celui de l'éval n'est pas montré
    const other = await scenario();
    await db.query(`insert into training_bonuses (assessment_id, student_id, user_id, points, source) values ($1, $2, $3, 1, 'auto')`,
      [other.assessmentId, other.studentId, TEACHER_B]);
    expect(await bonusSeen(other)).toBe(0);
  });

  it('un professeur ne lit et n\'écrit que ses bonus, depuis un vrai compte', async () => {
    const a = await scenario({ teacher: TEACHER_A });
    const b = await scenario({ teacher: TEACHER_B });
    await setBonus(a, 0.5);
    const count = async (assessmentId: string) => Number((await one<{ n: number }>(`select count(*)::int as n from training_bonuses where assessment_id = $1`, [assessmentId])).n);
    expect(await asUser(TEACHER_B, () => count(a.assessmentId))).toBe(0);
    expect(await asUser(TEACHER_A, () => count(a.assessmentId))).toBe(1);
    await expect(asUser(null, () => db.query(`select 1 from training_bonuses`), { role: 'anon' })).rejects.toThrow(/permission denied/);

    const write = (assessmentId: string, studentId: string) => db.query(
      `insert into training_bonuses (assessment_id, student_id, user_id, points, source) values ($1, $2, auth.uid(), 1, 'manuel')
       on conflict (assessment_id, student_id) do update set points = excluded.points, source = excluded.source`, [assessmentId, studentId],
    );
    await expect(asUser(TEACHER_A, () => write(b.assessmentId, b.studentId))).rejects.toThrow(/row-level security/);
    await expect(asUser(TEACHER_A, () => write(a.assessmentId, b.studentId))).rejects.toThrow(/row-level security/);
    await expect(asUser(TEACHER_A, () => write(a.assessmentId, a.studentId), { anonymous: true })).rejects.toThrow(/row-level security/);
    await asUser(TEACHER_A, () => write(a.assessmentId, a.studentId));
    expect((await one<{ source: string }>(`select source from training_bonuses where assessment_id = $1`, [a.assessmentId])).source).toBe('manuel');

    const changed = await asUser(TEACHER_B, () => db.query(`update training_bonuses set points = 20 where assessment_id = $1`, [a.assessmentId]));
    expect(changed.affectedRows ?? 0).toBe(0);
    const removed = await asUser(TEACHER_B, () => db.query(`delete from training_bonuses where assessment_id = $1`, [a.assessmentId]));
    expect(removed.affectedRows ?? 0).toBe(0);
    const own = await asUser(TEACHER_A, () => db.query(`delete from training_bonuses where assessment_id = $1`, [a.assessmentId]));
    expect(own.affectedRows).toBe(1);
  });

  it('contrôle les points et la source', async () => {
    const s = await scenario();
    for (const [points, source] of [[-0.5, 'auto'], [20.5, 'auto'], [1, 'autre']] as const) {
      await expect(setBonus(s, points, source), `${points} ${source}`).rejects.toThrow(/check constraint/);
    }
    await setBonus(s, 20, 'manuel');
  });
});
