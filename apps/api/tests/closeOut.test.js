// Close-out of a filled or archived vacancy (PRD BR-22; S15, decided Oct 10, 2026; TC-79): which statuses move
// where, pool entries, cancelled attempts and requests, neutral notices, system actor + reason, lock order.
import { APPLICATION_OUTCOME, APPLICATION_STATUS as A, BLOCKS_APPLYING_STATUSES } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { CLOSE_OUT_REASON, closeOutCandidates, closeOutTarget, closeOutVacancy, countEndorsed } from "../src/domain/closeOut.js";

const VACANCY = "66666666-6666-4666-8666-666666666666";

/** A fake transaction client over a list of applications (stale-read safe updates like the real SQL). */
function fakeClient(applications, { actor = "hr-1", eventIds = {} } = {}) {
  const calls = [];
  const client = {
    calls,
    query: async (sql, params = []) => {
      const flat = sql.replace(/\s+/g, " ").trim();
      calls.push({ sql: flat, params });
      if (flat.startsWith('select application_id as "applicationId", applicant_id as "applicantId" from public.application')) {
        const wanted = params[1];
        return {
          rows: applications
            .filter((a) => wanted.includes(a.status))
            .sort((x, y) => x.applicationId.localeCompare(y.applicationId))
            .map(({ applicationId, applicantId }) => ({ applicationId, applicantId })),
        };
      }
      if (flat.startsWith("select applicant_id from public.applicant")) return { rows: [] };
      if (flat.includes("for update of a")) {
        return {
          rows: applications
            .filter((a) => params[0].includes(a.applicationId))
            .sort((x, y) => x.applicationId.localeCompare(y.applicationId))
            .map((a) => ({ applicationId: a.applicationId, applicantId: a.applicantId, status: a.status, userId: `u-${a.applicationId}` })),
        };
      }
      if (flat.startsWith('select job_title as "jobTitle"')) return { rows: [{ jobTitle: "Store Crew" }] };
      if (flat.includes("current_setting('vera.actor_id'")) return { rows: [{ actor }] };
      if (flat.startsWith("update public.application set status = $3")) {
        const app = applications.find((a) => a.applicationId === params[0]);
        if (!app || app.status !== params[1]) return { rows: [], rowCount: 0 };
        app.status = params[2];
        return { rows: [], rowCount: 1 };
      }
      if (flat.includes('as "endorsed"')) return { rows: [{ endorsed: applications.filter((a) => params[1].includes(a.status)).length }] };
      // decision 53: the cancelled attempts' calendar events (eventIds: applicationId → event ids, null = no event)
      if (flat.startsWith("update public.interview_schedule set status = $2")) {
        return { rows: (eventIds[params[0]] ?? []).map((calendarEventId) => ({ calendarEventId })), rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  return client;
}

const app = (applicationId, status, applicantId = `p-${applicationId}`) => ({ applicationId, applicantId, status });
const sqlOf = (client, start) => client.calls.filter((c) => c.sql.startsWith(start));

describe("closeOutTarget (BR-22)", () => {
  it("waiting, shortlisted (locked or not), and interview stages → not_selected", () => {
    for (const s of [A.WAITING_POOL, A.SHORTLISTED, A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED]) expect(closeOutTarget(s)).toBe(A.NOT_SELECTED);
  });

  it("passed, notified, or confirmed but not endorsed → standby (decided Oct 10)", () => {
    for (const s of [A.PASSED, A.PASSED_AWAITING_CONFIRMATION, A.FOR_ENDORSEMENT]) expect(closeOutTarget(s)).toBe(A.STANDBY);
  });

  it("endorsed (client decision pending), hired, and every final status stay", () => {
    for (const s of [A.ENDORSED, A.HIRED, A.DID_NOT_PASS, A.DROPPED, A.ARCHIVED, A.NOT_SELECTED, A.STANDBY, A.PRESCREEN_FAILED]) {
      expect(closeOutTarget(s)).toBeNull();
    }
  });

  it("not_selected and standby are neutral (no company block) and not ongoing (BR-17: the applicant is free)", () => {
    expect(APPLICATION_OUTCOME.NEUTRAL).toEqual(expect.arrayContaining([A.NOT_SELECTED, A.STANDBY]));
    expect(APPLICATION_OUTCOME.FAILED).not.toContain(A.NOT_SELECTED);
    expect(APPLICATION_OUTCOME.FAILED).not.toContain(A.STANDBY);
    expect(BLOCKS_APPLYING_STATUSES).not.toContain(A.NOT_SELECTED);
    expect(BLOCKS_APPLYING_STATUSES).not.toContain(A.STANDBY);
    expect(BLOCKS_APPLYING_STATUSES).toContain(A.PASSED); // sanity: the list is the ongoing set
  });
});

describe("closeOutVacancy", () => {
  it("TC-79: moves each open application, writes pool entries and neutral notices, as the system with the reason", async () => {
    const apps = [
      app("a1", A.WAITING_POOL),
      app("a2", A.SHORTLISTED),
      app("a3", A.INTERVIEW_SCHEDULED),
      app("a4", A.PASSED),
      app("a5", A.PASSED_AWAITING_CONFIRMATION),
      app("a6", A.ENDORSED),
      app("a7", A.DID_NOT_PASS),
    ];
    const client = fakeClient(apps);
    await expect(closeOutVacancy(client, VACANCY, "archived")).resolves.toEqual({ notSelected: ["a1", "a2", "a3"], standby: ["a4", "a5"], cancelledEventIds: [] });

    expect(apps.map((a) => [a.applicationId, a.status])).toEqual([
      ["a1", A.NOT_SELECTED],
      ["a2", A.NOT_SELECTED],
      ["a3", A.NOT_SELECTED],
      ["a4", A.STANDBY],
      ["a5", A.STANDBY],
      ["a6", A.ENDORSED],
      ["a7", A.DID_NOT_PASS],
    ]);

    const moves = sqlOf(client, "update public.application set status = $3");
    expect(moves.map((m) => m.params)).toEqual([
      ["a1", A.WAITING_POOL, A.NOT_SELECTED, CLOSE_OUT_REASON.archived],
      ["a2", A.SHORTLISTED, A.NOT_SELECTED, CLOSE_OUT_REASON.archived],
      ["a3", A.INTERVIEW_SCHEDULED, A.NOT_SELECTED, CLOSE_OUT_REASON.archived],
      ["a4", A.PASSED, A.STANDBY, CLOSE_OUT_REASON.archived],
      ["a5", A.PASSED_AWAITING_CONFIRMATION, A.STANDBY, CLOSE_OUT_REASON.archived],
    ]);
    expect(CLOSE_OUT_REASON.archived).toBe("close-out: vacancy archived");

    // system actor: cleared before the first move, restored after the last one
    const clear = client.calls.findIndex((c) => c.sql === "select set_config('vera.actor_id', '', true)");
    const firstMove = client.calls.findIndex((c) => c.sql.startsWith("update public.application set status = $3"));
    const restore = client.calls.findIndex((c) => c.sql === "select set_config('vera.actor_id', $1, true)" && c.params[0] === "hr-1");
    expect(clear).toBeGreaterThan(-1);
    expect(firstMove).toBeGreaterThan(clear);
    expect(restore).toBeGreaterThan(client.calls.findLastIndex((c) => c.sql.startsWith("update public.application set status = $3")));

    // pool entries (old active entry closed first, per applicant), with the right reason
    const inserts = sqlOf(client, "insert into public.talent_pool");
    expect(inserts.map((c) => c.params)).toEqual([
      ["p-a1", "a1", "not_selected"],
      ["p-a2", "a2", "not_selected"],
      ["p-a3", "a3", "not_selected"],
      ["p-a4", "a4", "standby"],
      ["p-a5", "a5", "standby"],
    ]);
    expect(sqlOf(client, "update public.talent_pool set removed_at = now()")).toHaveLength(5);

    // notices: not_selected for the first three, moved_to_standby for the passed ones
    const notices = sqlOf(client, "insert into public.notification");
    expect(notices.map((n) => [n.params[1], n.params[2]])).toEqual([
      ["a1", "not_selected"],
      ["a2", "not_selected"],
      ["a3", "not_selected"],
      ["a4", "moved_to_standby"],
      ["a5", "moved_to_standby"],
    ]);
    for (const n of notices) expect(`${n.params[3]} ${n.params[4]}`).not.toMatch(/claygo|kabayan|company|score|%|status_reason/i);

    // open attempts and pending requests of not-selected applications are cancelled; deadlines cleared for all moves
    const attempts = sqlOf(client, "update public.interview_schedule set status = $2::public.interview_status");
    expect(attempts.map((c) => c.params[0])).toEqual(["a1", "a2", "a3"]);
    // Phase 4: a reschedule request waiting for HR is cancelled too (LIVE_INTERVIEW_STATUSES = the one-open index)
    expect(attempts[0].params.slice(1)).toEqual(["cancelled", ["pending_confirmation", "confirmed", "reschedule_requested"]]);
    const requests = sqlOf(client, "update public.document_request set status = $2::public.request_status");
    expect(requests.map((c) => c.params)).toEqual([
      ["a1", "cancelled", "pending"],
      ["a2", "cancelled", "pending"],
      ["a3", "cancelled", "pending"],
    ]);
    expect(sqlOf(client, "update public.application set action_due_at = null").map((c) => c.params[0])).toEqual(["a1", "a2", "a3", "a4", "a5"]);
  });

  it("locks level by level: every applicant (ascending id) before every application (ascending id)", async () => {
    const apps = [app("b2", A.WAITING_POOL, "p-9"), app("b1", A.PASSED, "p-3"), app("b3", A.SHORTLISTED, "p-3")];
    const client = fakeClient(apps);
    await closeOutVacancy(client, VACANCY, "filled");

    const applicantLock = client.calls.findIndex((c) => c.sql.startsWith("select applicant_id from public.applicant"));
    const applicationLock = client.calls.findIndex((c) => c.sql.includes("for update of a"));
    expect(applicantLock).toBeGreaterThan(-1);
    expect(applicationLock).toBeGreaterThan(applicantLock);
    expect(client.calls[applicantLock].sql).toMatch(/where applicant_id = any\(\$1::uuid\[\]\) order by applicant_id for update$/);
    expect(client.calls[applicantLock].params).toEqual([["p-3", "p-9"]]);
    expect(client.calls[applicationLock].sql).toMatch(/where a\.application_id = any\(\$1::uuid\[\]\) order by a\.application_id for update of a$/);
    expect(client.calls[applicationLock].params).toEqual([["b1", "b2", "b3"]]);
    // no application row is moved before both lock statements ran
    const firstMove = client.calls.findIndex((c) => c.sql.startsWith("update public.application set status = $3"));
    expect(firstMove).toBeGreaterThan(applicationLock);
    // the fill reason (S16 hook)
    expect(sqlOf(client, "update public.application set status = $3")[0].params[3]).toBe("close-out: vacancy filled");
  });

  it("reads the open applications with a typed status array", async () => {
    const client = fakeClient([app("c1", A.WAITING_POOL)]);
    await closeOutVacancy(client, VACANCY, "archived");
    const read = client.calls[0];
    expect(read.sql).toMatch(/where job_vacancy_id = \$1::uuid and status = any\(\$2::public\.application_status\[\]\) order by application_id$/);
    expect(read.params[1]).toEqual([
      A.WAITING_POOL, A.SHORTLISTED, A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED,
      A.PASSED, A.PASSED_AWAITING_CONFIRMATION, A.FOR_ENDORSEMENT,
    ]);
  });

  it("nothing open: no locks beyond the caller's, no writes", async () => {
    const client = fakeClient([app("d1", A.HIRED), app("d2", A.DID_NOT_PASS)]);
    await expect(closeOutVacancy(client, VACANCY, "archived")).resolves.toEqual({ notSelected: [], standby: [], cancelledEventIds: [] });
    expect(client.calls).toHaveLength(1);
  });

  it("rejects an unknown cause before touching anything", async () => {
    const client = fakeClient([app("e1", A.WAITING_POOL)]);
    await expect(closeOutVacancy(client, VACANCY, "closed")).rejects.toThrow(/Unknown close-out cause/);
    expect(client.calls).toHaveLength(0);
  });

  it("S16 fill: an endorsed applicant still waiting for the client → standby; the item keeps outcome pending with remarks", async () => {
    const apps = [app("g1", A.ENDORSED), app("g2", A.HIRED), app("g3", A.PASSED_AWAITING_CONFIRMATION), app("g4", A.WAITING_POOL)];
    const client = fakeClient(apps);
    await expect(closeOutVacancy(client, VACANCY, "filled")).resolves.toEqual({ notSelected: ["g4"], standby: ["g1", "g3"], cancelledEventIds: [] });
    expect(apps.map((a) => [a.applicationId, a.status])).toEqual([
      ["g1", A.STANDBY],
      ["g2", A.HIRED],
      ["g3", A.STANDBY],
      ["g4", A.NOT_SELECTED],
    ]);
    expect(sqlOf(client, "update public.application set status = $3")[0].params).toEqual(["g1", A.ENDORSED, A.STANDBY, "close-out: vacancy filled"]);
    const remarks = sqlOf(client, "update public.endorsement_item set outcome_remarks = $2");
    expect(remarks.map((c) => c.params)).toEqual([["g1", "vacancy filled", "pending"]]);
    expect(remarks[0].sql).toMatch(/where application_id = \$1::uuid and outcome = \$3::public\.endorsement_outcome$/);
    expect(sqlOf(client, "insert into public.talent_pool").map((c) => c.params)).toEqual([
      ["p-g1", "g1", "standby"],
      ["p-g3", "g3", "standby"],
      ["p-g4", "g4", "not_selected"],
    ]);
    expect(sqlOf(client, "insert into public.notification").map((n) => [n.params[1], n.params[2]])).toEqual([
      ["g1", "moved_to_standby"],
      ["g3", "moved_to_standby"],
      ["g4", "not_selected"],
    ]);
  });

  it("archive never moves an endorsed applicant (the caller refuses archive while anyone is endorsed)", async () => {
    const apps = [app("h1", A.ENDORSED), app("h2", A.PASSED)];
    const client = fakeClient(apps);
    await expect(closeOutVacancy(client, VACANCY, "archived")).resolves.toEqual({ notSelected: [], standby: ["h2"], cancelledEventIds: [] });
    expect(apps[0].status).toBe(A.ENDORSED);
    expect(closeOutTarget(A.ENDORSED, "archived")).toBeNull();
    expect(closeOutTarget(A.ENDORSED, "filled")).toBe(A.STANDBY);
    expect(sqlOf(client, "update public.endorsement_item")).toEqual([]);
  });

  it("closeOutCandidates reads the statuses of the cause: fill adds everyone with the client (S16, Phase 2)", async () => {
    const client = fakeClient([
      app("k1", A.ENDORSED), app("k2", A.SHORTLISTED), app("k3", A.FINAL_INTERVIEW_SCHEDULED), app("k4", A.FOR_HIRING),
      app("k5", A.FOR_TRAINING), app("k6", A.FOR_REQUIREMENTS), app("k7", A.FOR_ORIENTATION), app("k8", A.HIRED),
    ]);
    await expect(closeOutCandidates(client, VACANCY, "filled")).resolves.toEqual(
      ["k1", "k2", "k3", "k4", "k5", "k6", "k7"].map((id) => ({ applicationId: id, applicantId: `p-${id}` })), // never hired
    );
    expect(client.calls[0].params[1]).toEqual([
      A.WAITING_POOL, A.SHORTLISTED, A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED,
      A.PASSED, A.PASSED_AWAITING_CONFIRMATION, A.FOR_ENDORSEMENT,
      A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_HIRING, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION, // 37C
    ]);
    await expect(closeOutCandidates(client, VACANCY, "archived")).resolves.toEqual([{ applicationId: "k2", applicantId: "p-k2" }]);
  });

  it("countEndorsed counts everyone with the client (endorsed, final interview, for hiring, the 37C stages) with a typed array parameter", async () => {
    const client = fakeClient([
      app("f1", A.ENDORSED), app("f2", A.PASSED), app("f3", A.FINAL_INTERVIEW_SCHEDULED), app("f4", A.FOR_HIRING), app("f5", A.HIRED),
      app("f6", A.FOR_TRAINING), app("f7", A.FOR_REQUIREMENTS), app("f8", A.FOR_ORIENTATION),
    ]);
    await expect(countEndorsed(client, VACANCY)).resolves.toBe(6); // archive refused while any of them exists
    expect(client.calls[0].sql).toMatch(/where job_vacancy_id = \$1::uuid and status = any\(\$2::public\.application_status\[\]\)$/);
    expect(client.calls[0].params).toEqual([
      VACANCY, [A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_HIRING, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION],
    ]);
  });

  it("decision 37C fill: the client stages → standby like the final interview; items keep outcome pending with remarks", async () => {
    const apps = [app("s1", A.FOR_TRAINING), app("s2", A.FOR_REQUIREMENTS), app("s3", A.FOR_ORIENTATION), app("s4", A.HIRED)];
    const client = fakeClient(apps);
    await expect(closeOutVacancy(client, VACANCY, "filled")).resolves.toEqual({ notSelected: [], standby: ["s1", "s2", "s3"], cancelledEventIds: [] });
    expect(apps.map((a) => a.status)).toEqual([A.STANDBY, A.STANDBY, A.STANDBY, A.HIRED]);
    expect(sqlOf(client, "update public.endorsement_item set outcome_remarks = $2").map((c) => c.params[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("Phase 2 fill: final interview scheduled and for hiring → standby, items keep outcome pending with remarks", async () => {
    const apps = [app("m1", A.FINAL_INTERVIEW_SCHEDULED), app("m2", A.FOR_HIRING), app("m3", A.HIRED)];
    const client = fakeClient(apps);
    await expect(closeOutVacancy(client, VACANCY, "filled")).resolves.toEqual({ notSelected: [], standby: ["m1", "m2"], cancelledEventIds: [] });
    expect(apps.map((a) => a.status)).toEqual([A.STANDBY, A.STANDBY, A.HIRED]);
    expect(sqlOf(client, "update public.endorsement_item set outcome_remarks = $2").map((c) => c.params)).toEqual([
      ["m1", "vacancy filled", "pending"],
      ["m2", "vacancy filled", "pending"],
    ]);
    for (const s of [A.FINAL_INTERVIEW_SCHEDULED, A.FOR_HIRING]) {
      expect(closeOutTarget(s, "filled")).toBe(A.STANDBY);
      expect(closeOutTarget(s, "archived")).toBeNull();
    }
  });

  it("decision 40-3: archiving a filled vacancy moves nobody (the fill's close-out already ran), with the guard at 0", async () => {
    // a whole vacancy before the fill: one per open stage, plus final statuses from earlier
    const apps = [
      app("z1", A.WAITING_POOL), app("z2", A.SHORTLISTED), app("z3", A.INTERVIEW_CONFIRMED), app("z4", A.PASSED),
      app("z5", A.FOR_ENDORSEMENT), app("z6", A.FINAL_INTERVIEW_SCHEDULED), app("z7", A.FOR_TRAINING),
      app("z8", A.HIRED), app("z9", A.TRAINING_FAILED), app("z10", A.DID_NOT_PASS), app("z11", A.ARCHIVED),
    ];
    await closeOutVacancy(fakeClient(apps), VACANCY, "filled");
    const afterFill = apps.map((a) => a.status);
    expect(afterFill).toEqual([
      A.NOT_SELECTED, A.NOT_SELECTED, A.NOT_SELECTED, A.STANDBY, A.STANDBY, A.STANDBY, A.STANDBY,
      A.HIRED, A.TRAINING_FAILED, A.DID_NOT_PASS, A.ARCHIVED,
    ]);

    // then HR archives the filled vacancy
    const client = fakeClient(apps);
    await expect(countEndorsed(client, VACANCY)).resolves.toBe(0);
    await expect(closeOutVacancy(client, VACANCY, "archived")).resolves.toEqual({ notSelected: [], standby: [], cancelledEventIds: [] });
    expect(apps.map((a) => a.status)).toEqual(afterFill); // nothing moved
    expect(client.calls.filter((c) => /^(insert|update|delete)/.test(c.sql))).toEqual([]); // nothing written
  });
});

describe("decision 53: the calendar events of the cancelled attempts", () => {
  it("are returned (never null ones) for the caller to delete after its commit; closeOut itself never calls Google", async () => {
    const apps = [app("c1", A.INTERVIEW_CONFIRMED), app("c2", A.SHORTLISTED), app("c3", A.WAITING_POOL), app("c4", A.PASSED)];
    const client = fakeClient(apps, { eventIds: { c1: ["ev-c1"], c2: [null] } });
    const result = await closeOutVacancy(client, VACANCY, "archived");
    expect(result).toEqual({ notSelected: ["c1", "c2", "c3"], standby: ["c4"], cancelledEventIds: ["ev-c1"] });
    const attempts = sqlOf(client, "update public.interview_schedule set status = $2::public.interview_status");
    expect(attempts[0].sql).toContain('returning calendar_event_id as "calendarEventId"');
  });
});
