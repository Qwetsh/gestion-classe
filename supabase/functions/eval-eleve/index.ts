import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  bestScore, deriveToken, EVAL_TOKEN, evalView, finishedPriorities, knownExercises, MIN_SECRET_LENGTH, parseLinksRequest,
  parseProgressItems, succeededExercises, tokenHash, trainingPoints, isUuid, type DoneScores, type EvalView,
} from "./logic.ts";
import { mobileDoc } from "../version-mobile/rules.ts";
import { imagePaths, ownedPaths } from "../classeur-eleve/release.ts";

/**
 * QR code personnel de la fiche de correction (PLAN_remediation_qr.md, lot 1).
 *
 * Le QR d'un élève ouvre (lot 2) la page /e#<jeton> : sa correction et ses priorités de
 * remédiation pour une éval, sans la note. Seuls s'enregistrent les exercices qu'il termine (fait,
 * meilleur score), pour son professeur. Le jeton est après le # : il n'est
 * jamais dans une adresse envoyée à un serveur ; le navigateur le transmet ici dans le corps d'un
 * POST. La base n'en garde que l'empreinte (migration 108).
 *
 * Cinq appels (POST, JSON) :
 *  - { action: "get", token }                         → la page du QR. Trois réponses, toujours en
 *      200 : { state: "expired" } (jeton inconnu, expiré, coupé, éval ou élève supprimé : toutes
 *      identiques), { state: "pending" } (éval pas encore publiée ou corrections retenues),
 *      { state: "open", prenom, evaluation, correction, remediation, faits } (faits : les exercices
 *      que le serveur sait terminés, quand il y a des exercices). Rien n'est écrit.
 *  - { action: "links", assessmentId, studentIds?, days? } (professeur connecté) → les jetons de ses
 *      élèves pour l'export de la fiche : { generation, links: [{ studentId, token, expiresAt }] }.
 *      Réimprimer redonne les mêmes jetons ; l'expiration (60 jours par défaut) est repoussée s'il le
 *      faut, jamais avancée.
 *  - { action: "revoke", assessmentId } (professeur connecté) → « Couper les liens » de l'éval :
 *      { generation }. Tous les QR déjà imprimés répondent « plus valable ».
 *  - { action: "correction", token } (lot 5) → le cours de correction de l'éval, au format
 *      téléphone : mêmes verrous que "get", relus à chaque appel. { state: "expired" | "pending" },
 *      ou { state: "open", correction: null } (pas de cours de correction rattaché), ou
 *      { state: "open", correction: { title, doc, images } }. Du cours ne sort que ce que sort la
 *      version téléphone d'un QR (version-mobile/rules.ts, mobileDoc) : ni écrans du tableau, ni
 *      zones d'écriture, ni notes du professeur, ni conseils de notation. Les images sont des
 *      adresses signées de courte durée. Ce chemin est le seul par lequel un QR ouvre une
 *      correction (exception écrite à la règle du 25/11/2026, PLAN_remediation_qr.md § 4.5).
 *  - { action: "progress", token, items: [{ id, score? }] } → l'élève a terminé ces exercices :
 *      mêmes verrous que "get", exercices ouverts à l'élève seulement (les autres identifiants sont
 *      ignorés). Garde le fait et le meilleur score (0 à 1), jamais une réponse (remediation_progress).
 *      Recalcule le bonus d'entraînement de l'élève (training_bonuses, source "auto" : 0,5 par
 *      priorité terminée, 1,5 au plus ; un exercice compte quand il est réussi, règle dans
 *      logic.ts), sauf si le professeur l'a changé à la main (source "manuel").
 *      { state: "expired" | "pending" }, ou { state: "open", faits, reussis }.
 *
 * Secret EVAL_ELEVE_SECRET (32 caractères au moins) à poser avant le premier déploiement :
 *   npx supabase secrets set EVAL_ELEVE_SECRET=<valeur aléatoire> --project-ref djodkjysovalpufgevrr
 * Le changer change tous les QR (comme « Couper les liens » partout) : ne pas y toucher ensuite.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Panne de la base : à ne pas confondre avec un refus. */
class ServerError extends Error {}
function must<T>(res: { data: T; error: unknown }): T {
  if (res.error) {
    console.error("eval-eleve", res.error);
    throw new ServerError();
  }
  return res.data;
}

/** Professeur connecté (vrai compte, pas une session anonyme), ou null. */
async function currentTeacher(sb: SupabaseClient, req: Request): Promise<string | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return null;
  const { data } = await sb.auth.getUser(jwt);
  const user = data?.user;
  if (!user?.id || user.is_anonymous) return null;
  return user.id;
}

type Link = { assessment_id: string; student_id: string; user_id: string };

/** Le lien de ce jeton (éval, élève, professeur), lu après les verrous de _eval_link_get. */
async function linkOf(sb: SupabaseClient, hash: string): Promise<Link | null> {
  const link = must(await sb
    .from("assessment_student_links")
    .select("assessment_id, student_id, user_id")
    .eq("token_hash", hash)
    .maybeSingle()) as Record<string, unknown> | null;
  if (!link || !isUuid(link.assessment_id) || !isUuid(link.student_id) || !isUuid(link.user_id)) return null;
  return { assessment_id: link.assessment_id, student_id: link.student_id, user_id: link.user_id };
}

/** Les exercices terminés de l'élève pour cette éval, avec leur meilleur score. */
async function doneOf(sb: SupabaseClient, link: Link): Promise<Map<string, number | null>> {
  const rows = must(await sb
    .from("remediation_progress")
    .select("exercise_id, best_score")
    .eq("assessment_id", link.assessment_id)
    .eq("student_id", link.student_id)
    .eq("user_id", link.user_id)
    .eq("done", true)) as { exercise_id: string; best_score: number | string | null }[] | null;
  const done = new Map<string, number | null>();
  for (const r of rows ?? []) done.set(r.exercise_id, r.best_score === null ? null : Number(r.best_score));
  return done;
}

async function getView(sb: SupabaseClient, token: unknown): Promise<Response> {
  // Mal formé : même réponse qu'un jeton inconnu, sans même interroger la base
  if (typeof token !== "string" || !EVAL_TOKEN.test(token)) return json({ state: "expired" });
  const hash = await tokenHash(token);
  const view = evalView(must(await sb.rpc("_eval_link_get", { p_token_hash: hash })));
  if (view.state !== "open" || !view.remediation) return json(view);
  const link = await linkOf(sb, hash);
  if (!link) return json({ state: "expired" });
  const known = knownExercises(view.remediation);
  const done = await doneOf(sb, link);
  const faits = [...done.keys()].filter((id) => known.has(id));
  return json({ ...view, faits, reussis: succeededExercises(view.remediation.soucis, done) });
}

/**
 * Bonus d'entraînement de l'élève (migration 112), recalculé d'après ses exercices réussis. Une valeur
 * changée par le professeur (source "manuel") n'est jamais écrasée ; un bonus nul n'est écrit que
 * s'il en remplace un autre.
 */
async function updateBonus(
  sb: SupabaseClient,
  link: Link,
  remediation: NonNullable<Extract<EvalView, { state: "open" }>["remediation"]>,
  done: DoneScores,
): Promise<void> {
  const points = trainingPoints(finishedPriorities(remediation.soucis, remediation.priorites, done).length);
  const current = must(await sb
    .from("training_bonuses")
    .select("points, source")
    .eq("assessment_id", link.assessment_id)
    .eq("student_id", link.student_id)
    .maybeSingle()) as { points: number | string; source: string } | null;
  if (current?.source === "manuel") return;
  if (current ? Number(current.points) === points : points === 0) return;
  must(await sb.from("training_bonuses").upsert({
    assessment_id: link.assessment_id,
    student_id: link.student_id,
    user_id: link.user_id,
    points,
    source: "auto",
    updated_at: new Date().toISOString(),
  }, { onConflict: "assessment_id,student_id" }));
}

async function recordProgress(sb: SupabaseClient, token: unknown, rawItems: unknown): Promise<Response> {
  if (typeof token !== "string" || !EVAL_TOKEN.test(token)) return json({ state: "expired" });
  const hash = await tokenHash(token);
  // Les verrous de l'éval, comme la page : rien ne s'enregistre derrière une page fermée
  const view = evalView(must(await sb.rpc("_eval_link_get", { p_token_hash: hash })));
  if (view.state !== "open") return json({ state: view.state });
  if (!view.remediation) return json({ error: "bad_request" }, 400);
  const items = parseProgressItems(rawItems, knownExercises(view.remediation));
  if (!items) return json({ error: "bad_request" }, 400);
  const link = await linkOf(sb, hash);
  if (!link) return json({ state: "expired" });

  const done = await doneOf(sb, link);
  if (items.length > 0) {
    const now = new Date().toISOString();
    must(await sb.from("remediation_progress").upsert(
      items.map((it) => ({
        assessment_id: link.assessment_id,
        student_id: link.student_id,
        user_id: link.user_id,
        exercise_id: it.id,
        done: true,
        // Le meilleur score ne baisse jamais
        best_score: done.has(it.id) ? bestScore(done.get(it.id)!, it.score) : it.score,
        updated_at: now,
      })),
      { onConflict: "assessment_id,student_id,exercise_id" },
    ));
    for (const it of items) done.set(it.id, done.has(it.id) ? bestScore(done.get(it.id)!, it.score) : it.score);
  }
  await updateBonus(sb, link, view.remediation, done);
  const known = knownExercises(view.remediation);
  return json({
    state: "open",
    faits: [...done.keys()].filter((id) => known.has(id)),
    reussis: succeededExercises(view.remediation.soucis, done),
  });
}

const BUCKET = "board-assets";
/** Durée de vie des adresses d'images : le temps de lire la correction (la page se relit au-delà). */
const SIGNED_URL_TTL = 60 * 60 * 6;

async function getCorrection(sb: SupabaseClient, token: unknown): Promise<Response> {
  if (typeof token !== "string" || !EVAL_TOKEN.test(token)) return json({ state: "expired" });
  const hash = await tokenHash(token);
  // Les verrous de l'éval, exactement comme la page : publiée, onglet Notes ouvert, corrections libérées
  const view = evalView(must(await sb.rpc("_eval_link_get", { p_token_hash: hash })));
  if (view.state !== "open") return json({ state: view.state });
  const none = json({ state: "open", correction: null });
  if (!view.correction) return none;

  const link = must(await sb
    .from("assessment_student_links")
    .select("assessment_id, user_id")
    .eq("token_hash", hash)
    .maybeSingle()) as { assessment_id: unknown; user_id: unknown } | null;
  if (!link || !isUuid(link.assessment_id) || !isUuid(link.user_id)) return json({ state: "expired" });
  const assessment = must(await sb
    .from("written_assessments")
    .select("library_correction_board_id")
    .eq("id", link.assessment_id)
    .eq("user_id", link.user_id)
    .eq("is_deleted", false)
    .maybeSingle()) as { library_correction_board_id: unknown } | null;
  const boardId = assessment?.library_correction_board_id;
  if (!isUuid(boardId)) return none;
  // Le cours doit appartenir au professeur de l'éval
  const board = must(await sb
    .from("boards")
    .select("title, doc")
    .eq("id", boardId)
    .eq("user_id", link.user_id)
    .maybeSingle()) as { title: unknown; doc: unknown } | null;
  if (!board) return none;
  const doc = mobileDoc(board.doc, "qr");
  if (!doc) return none;

  const images: Record<string, string> = {};
  const paths = ownedPaths(imagePaths(doc.content), link.user_id);
  if (paths.length > 0) {
    const signed = must(await sb.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL));
    for (const s of signed ?? []) if (s.path && s.signedUrl) images[s.path] = s.signedUrl;
  }
  return json({ state: "open", correction: { title: typeof board.title === "string" ? board.title : "", doc, images } });
}

async function issueLinks(sb: SupabaseClient, userId: string, body: Record<string, unknown>): Promise<Response> {
  const secret = Deno.env.get("EVAL_ELEVE_SECRET") ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    console.error("eval-eleve: EVAL_ELEVE_SECRET absent ou trop court");
    return json({ error: "not_configured" }, 500);
  }
  const request = parseLinksRequest(body);
  if (!request) return json({ error: "bad_request" }, 400);

  const issued = must(await sb.rpc("_eval_links_issue", {
    p_user_id: userId,
    p_assessment_id: request.assessmentId,
    p_student_ids: request.studentIds,
  })) as { generation: number; students: string[] } | null;
  if (!issued) return json({ error: "forbidden" }, 403);

  const tokens = new Map<string, string>();
  const links: { student_id: string; token_hash: string }[] = [];
  for (const studentId of issued.students) {
    const token = await deriveToken(secret, request.assessmentId, studentId, issued.generation);
    tokens.set(studentId, token);
    links.push({ student_id: studentId, token_hash: await tokenHash(token) });
  }

  const stored = must(await sb.rpc("_eval_links_store", {
    p_user_id: userId,
    p_assessment_id: request.assessmentId,
    p_generation: issued.generation,
    p_links: links,
    p_days: request.days,
  })) as { student_id: string; expires_at: string }[] | null;
  // Liens coupés pendant la préparation : on ne rend pas des jetons déjà morts
  if (!stored) return json({ error: "conflict" }, 409);

  return json({
    generation: issued.generation,
    links: stored
      .filter((l) => tokens.has(l.student_id))
      .map((l) => ({ studentId: l.student_id, token: tokens.get(l.student_id)!, expiresAt: l.expires_at })),
  });
}

async function revokeLinks(sb: SupabaseClient, userId: string, assessmentId: unknown): Promise<Response> {
  if (!isUuid(assessmentId)) return json({ error: "bad_request" }, 400);
  const generation = must(await sb.rpc("_eval_links_revoke", { p_user_id: userId, p_assessment_id: assessmentId.toLowerCase() }));
  if (generation === null) return json({ error: "forbidden" }, 403);
  return json({ generation });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "bad_request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  try {
    switch (body.action) {
      case "get":
        return await getView(sb, body.token);
      case "correction":
        return await getCorrection(sb, body.token);
      case "progress":
        return await recordProgress(sb, body.token, body.items);
      case "links":
      case "revoke": {
        const userId = await currentTeacher(sb, req);
        if (!userId) return json({ error: "unauthorized" }, 401);
        return body.action === "links"
          ? await issueLinks(sb, userId, body)
          : await revokeLinks(sb, userId, body.assessmentId);
      }
      default:
        return json({ error: "bad_request" }, 400);
    }
  } catch (err) {
    // Toute panne répond en 500 avec ses en-têtes (sans eux, le navigateur dirait « pas de connexion »)
    if (!(err instanceof ServerError)) console.error("eval-eleve", err);
    return json({ error: "server" }, 500);
  }
});
