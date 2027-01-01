import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

// Une classe fictive, ses deux professeurs et un faux jeu, dans une vraie base PostgreSQL en mémoire.
// Rien ne touche la production. Les noms et les codes sont inventés.

export const JEU = 'quatre-fragments';
export const PROF_SVT = '0000000a-0000-4000-8000-000000000001';
export const PROF_ANGLAIS = '0000000b-0000-4000-8000-000000000002';
export const PROF_AILLEURS = '0000000c-0000-4000-8000-000000000003';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const migration = (file: string) => read(`../../../../supabase-migrations/${file}`);

/** L'instruction `create [or replace] function [public.]<name>(` d'un fichier de migration, jusqu'à son `;`. */
function functionSql(file: string, name: string): string {
  const sql = migration(file);
  const start = sql.search(new RegExp(`create (or replace )?function (public\\.)?${name}\\(`, 'i'));
  if (start < 0) throw new Error(`${name} absente de ${file}`);
  const tag = /\bas\s+(\$[a-z_]*\$)/i.exec(sql.slice(start));
  if (!tag) throw new Error(`corps de ${name} introuvable`);
  const end = sql.indexOf(tag[1], start + tag.index + tag[0].length);
  return `${sql.slice(start, sql.indexOf(';', end) + 1)}\n`;
}

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class Base {
  db!: PGlite;
  ip = '203.0.113.7';

  static async neuve(): Promise<Base> {
    const b = new Base();
    b.db = new PGlite();
    await b.db.exec(read('./fixtures/socle-minijeux.sql'));
    for (const [file, name] of [
      ['096_school_join_approval.sql', 'is_real_account'], ['096_school_join_approval.sql', 'my_school_id'],
      ['096_school_join_approval.sql', 'check_class_school_link'],
      ['094_student_code_throttle.sql', '_student_code_ip_key'], ['094_student_code_throttle.sql', '_student_code_client_ip'],
      ['094_student_code_throttle.sql', '_student_code_gate'],
      ['110_shared_code_safety.sql', 'retire_student_code'], ['110_shared_code_safety.sql', 'generate_student_code'],
      ['043_shared_schools.sql', 'purge_orphan_student_identity'],
      ['114_school_rules_tightened.sql', 'lock_student_identity'], ['114_school_rules_tightened.sql', 'propagate_student_pseudo'],
      ['114_school_rules_tightened.sql', '_recode_shared_students'], ['114_school_rules_tightened.sql', 'remove_school_member'],
      ['114_school_rules_tightened.sql', 'import_school_students'],
    ]) {
      await b.db.exec(functionSql(file, name)).catch((e) => { throw new Error(`${file}, ${name} : ${e.message}`); });
    }
    await b.db.exec(`
      create trigger trg_check_class_school_link before insert or update of school_class_id on classes for each row execute function check_class_school_link();
      create trigger trg_retire_student_code after delete on student_identities for each row execute function retire_student_code();
      create trigger trg_generate_student_code before insert on students for each row execute function generate_student_code();
      create trigger trg_lock_student_identity before update on students for each row execute function lock_student_identity();
      create trigger trg_propagate_student_pseudo after update of pseudo on students for each row when (old.pseudo is distinct from new.pseudo) execute function propagate_student_pseudo();
      create trigger trg_purge_orphan_student_identity after delete on students for each row execute function purge_orphan_student_identity();
    `);
    await b.db.exec(migration('117_minijeux.sql'));
    await b.db.exec(migration('118_minijeux_suivi_onglet.sql'));
    return b;
  }

  /** Tout vider, sauf la fiche du jeu : plus rapide que de refaire une base à chaque essai. */
  async vide() {
    this.ip = '203.0.113.7';
    await this.db.exec(`truncate auth.users, schools, school_classes, classes, students, student_identities, retired_student_codes, student_code_failures, error_logs, minijeux_parties cascade`);
  }

  async rows<T = Json>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.db.query<T>(sql, params)).rows;
  }
  async val<T = any>(sql: string, params: unknown[] = []): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
    return Object.values((await this.rows<Record<string, T>>(sql, params))[0] ?? {})[0];
  }

  private async comme<T>(role: 'anon' | 'authenticated', uid: string | null, anonyme: boolean, fn: () => Promise<T>): Promise<T> {
    await this.db.query(
      `select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false), set_config('request.headers', $3, false)`,
      [uid ?? '', JSON.stringify(uid ? { sub: uid, is_anonymous: anonyme } : {}), JSON.stringify({ 'cf-connecting-ip': this.ip })],
    );
    await this.db.exec(`set role ${role}`);
    try {
      return await fn();
    } finally {
      await this.db.exec('reset role');
      await this.db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false), set_config('request.headers', '', false)`);
    }
  }

  /** Un visiteur sans compte : le jeu, sur un poste d'élève. */
  jeu<T>(fn: () => Promise<T>) { return this.comme('anon', null, false, fn); }
  prof<T>(uid: string, fn: () => Promise<T>, anonyme = false) { return this.comme('authenticated', uid, anonyme, fn); }

  /** Appelle une fonction, comme le ferait le client Supabase (paramètres nommés). */
  async rpc<T = Json>(name: string, args: Json = {}): Promise<T> {
    const noms = Object.keys(args);
    const valeurs = noms.map((n) => {
      const v = args[n];
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : n === 'p_eleves' || n === 'p_reponses' ? JSON.stringify(v) : v;
    });
    return this.val<T>(`select public.${name}(${noms.map((n, i) => `${n} => $${i + 1}`).join(', ')})`, valeurs);
  }
}

export interface Fictif {
  classeSvt: string; classeAnglais: string; classeAilleurs: string;
  code: Record<string, string>; svt: Record<string, string>; anglais: Record<string, string>; ailleurs: Record<string, string>;
}

/** La 5e Fictive, chez le professeur de SVT puis importée (mêmes codes) par celui d'anglais ; et une autre classe, chez un troisième. */
export async function classeFictive(b: Base, prenoms = ['Lina', 'Noé', 'Sacha', 'Inès']): Promise<Fictif> {
  await b.db.query(`insert into auth.users values ($1), ($2), ($3)`, [PROF_SVT, PROF_ANGLAIS, PROF_AILLEURS]);
  const ecole = await b.val(`insert into schools (name, created_by, verified_at) values ('Collège Fictif', $1, now()) returning id`, [PROF_SVT]);
  await b.db.query(`insert into school_members (school_id, user_id, display_name, subject, role) values ($1, $2, 'Prof de SVT', 'SVT', 'admin'), ($1, $3, 'Prof d''anglais', 'Anglais', 'member')`, [ecole, PROF_SVT, PROF_ANGLAIS]);
  const sc = await b.val(`insert into school_classes (school_id, school_year, name, name_key) values ($1, '2026-2027', '5e Fictive', '5fictive') returning id`, [ecole]);
  const classe = (uid: string, nom: string, lien: string | null) =>
    b.val<string>(`insert into classes (user_id, name, school_class_id) values ($1, $2, $3) returning id`, [uid, nom, lien]);
  const f: Fictif = {
    classeSvt: await classe(PROF_SVT, '5e Fictive', sc), classeAnglais: await classe(PROF_ANGLAIS, '5e Fictive (anglais)', sc),
    classeAilleurs: await classe(PROF_AILLEURS, '4e Ailleurs', null), code: {}, svt: {}, anglais: {}, ailleurs: {},
  };
  const fiche = async (uid: string, classId: string, prenom: string, vers: Record<string, string>) => {
    const [s] = await b.rows(`insert into students (user_id, class_id, pseudo, has_pap) values ($1, $2, $3, true) returning id, student_code`, [uid, classId, prenom]);
    vers[prenom] = s.id; f.code[prenom] = s.student_code;
  };
  for (const p of prenoms) await fiche(PROF_SVT, f.classeSvt, p, f.svt);
  await fiche(PROF_AILLEURS, f.classeAilleurs, 'Tom', f.ailleurs);
  const ids = (await b.rows(`select identity_id from students where class_id = $1`, [f.classeSvt])).map((r) => r.identity_id);
  await b.prof(PROF_ANGLAIS, () => b.rpc('import_school_students', { p_target_class_id: f.classeAnglais, p_identity_ids: ids }));
  for (const r of await b.rows(`select id, pseudo from students where class_id = $1`, [f.classeAnglais])) f.anglais[r.pseudo] = r.id;
  return f;
}

/** Un poste d'élèves : ce que fera le jeu (étapes 3 et 6), réduit à l'essentiel. */
export class Poste {
  presents: { prenom: string; jeton: string; depot: string; rev: number }[] = [];
  seance = randomUUID();
  seances: [string, number][] = [];
  etat: Json = {};
  n = 0;
  private b: Base;
  private f: Fictif;
  constructor(b: Base, f: Fictif) { this.b = b; this.f = f; }

  async entre(...prenoms: string[]) {
    for (const prenom of prenoms) {
      const r = await this.b.jeu(() => this.b.rpc('minijeu_entrer', { p_jeu: JEU, p_code: this.f.code[prenom] }));
      if (r.erreur) throw new Error(`${prenom} : ${r.erreur}`);
      this.presents.push({ prenom, jeton: r.jeton, depot: r.depot, rev: r.accueil.profil.rev });
    }
    return this;
  }
  part(prenom: string) { this.presents = this.presents.filter((p) => p.prenom !== prenom); }

  /** Une histoire neuve. */
  nouvelle(etat: Json = { lieu: 'yavin' }) { this.seance = randomUUID(); this.seances = []; this.n = 0; this.etat = etat; return this; }
  /** Recharge la partie d'un des présents : nouvelle séance. */
  async reprend(prenom: string, place = 1, precedent = false) {
    const p = await this.b.jeu(() => this.b.rpc('minijeu_partie', { p_jeton: this.presents.find((x) => x.prenom === prenom)!.jeton, p_place: place, p_precedent: precedent }));
    if (p.erreur) throw new Error(p.erreur);
    this.seance = randomUUID(); this.seances = p.seances; this.n = 0; this.etat = p.etat;
    return p;
  }
  /** Ce qu'enverrait une sauvegarde, sans l'envoyer. */
  partie() {
    this.n += 1;
    return { id: randomUUID(), seances: [...this.seances, [this.seance, this.n]], etat: this.etat, resume: { lieu: this.etat.lieu } };
  }
  async envoie(partie: Json | null, plus: Record<string, Json> = {}) {
    const r = await this.b.jeu(() => this.b.rpc('minijeu_enregistrer', {
      p_jeu: JEU, p_seance: this.seance, p_eleves: this.presents.map((p) => ({ jeton: p.jeton, ...plus[p.prenom] })), p_partie: partie,
    }));
    return Object.fromEntries(this.presents.map((p, i) => [p.prenom, r.eleves[i]])) as Record<string, Json>;
  }
  sauve(etat: Json = {}, plus: Record<string, Json> = {}) { this.etat = { ...this.etat, ...etat }; return this.envoie(this.partie(), plus); }

  rep(question: string, juste: boolean, plus: Json = {}) {
    return { id: randomUUID(), seance: this.seance, question, forme: 'preterit', juste, mode: 'choisi', equipe: Math.max(1, this.presents.length), il_y_a: 0, ...plus };
  }
}

/** Les parties d'un élève telles que le jeu les lui montre : { place: lieu }. */
export async function parties(b: Base, f: Fictif, prenom: string): Promise<Record<number, string>> {
  const r = await b.jeu(() => b.rpc('minijeu_entrer', { p_jeu: JEU, p_code: f.code[prenom] }));
  return Object.fromEntries(r.accueil.parties.map((p: Json) => [p.place, p.resume.lieu]));
}
