// Decision 55 remainder: Settings → Email log API (A14 HR and admin). The SQL and its parameters are checked (filters,
// Philippine-time dates, paging, never the message or the company), and the CSV export: header, quoting, the
// formula-injection guard, the BOM, and no email address (owner: data minimization).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { csvCell, toCsv } = await import("../src/lib/csv.js");
const { app } = await import("../src/app.js");

const VACANCY = "66666666-6666-4666-8666-666666666666";
const APP = "77777777-7777-4777-8777-777777777777";

let role;
let pageRows;
let csvRows;
let total;
let queries;

const LIST_ROW = {
  notificationId: "n1", createdAt: "2026-12-05T01:00:00.000Z", sentAt: "2026-12-05T01:00:20.000Z", applicantName: "Ana Cruz",
  email: "ana@example.test", jobTitle: "Cashier", title: "Interview scheduled: Cashier", delivery: "sent", attempts: 1, errorCode: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  pageRows = [LIST_ROW];
  csvRows = [];
  total = 41;
  queries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
    queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("count(*)::int as total")) return { rows: [{ total }] };
    if (sql.includes('as "created"')) return { rows: csvRows };
    return { rows: pageRows };
  });
});

const call = (path) => request(app).get(path).set("Authorization", "Bearer t");
const listQuery = () => queries.find((q) => q.sql.includes('as "notificationId"'));
const countQuery = () => queries.find((q) => q.sql.includes("count(*)::int as total"));

// ---------------------------------------------------------------- list

describe("GET /api/admin/email-log", () => {
  it("no filter: queued emails only (pending / sent / failed), newest first, 20 per page, with the total", async () => {
    const res = await call("/api/admin/email-log");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [LIST_ROW], meta: { page: 1, pageSize: 20, total: 41 } });
    const { sql, params } = listQuery();
    expect(sql).toContain("where n.email_status in ('pending', 'sent', 'failed')");
    expect(sql).toContain("order by created_at desc, notification_id limit $8 offset $9");
    expect(params).toEqual(["expired before sending", null, null, null, null, null, null, 20, 0]);
    expect(countQuery().params).toEqual(params.slice(0, 7)); // the same filters
  });

  it("'expired' = failed with \"expired before sending\" (the worker's 24-hour rule)", async () => {
    await call("/api/admin/email-log?status=expired");
    const { sql, params } = listQuery();
    expect(sql).toContain("case when n.email_status = 'failed' and n.email_error = $1::text then 'expired' else n.email_status::text end as delivery");
    expect(sql).toContain("($2::text is null or delivery = $2::text)");
    expect(params.slice(0, 2)).toEqual(["expired before sending", "expired"]);
  });

  it("dates are Philippine calendar days: from 00:00 Manila to the end of the 'to' day", async () => {
    await call("/api/admin/email-log?from=2026-12-01&to=2026-12-05");
    const { sql, params } = listQuery();
    expect(sql).toContain("($3::date is null or created_at >= ($3::date at time zone 'Asia/Manila'))");
    expect(sql).toContain("($4::date is null or created_at < (($4::date + 1) at time zone 'Asia/Manila'))");
    expect(params.slice(2, 4)).toEqual(["2026-12-01", "2026-12-05"]);
  });

  it("vacancy, application and the applicant search (name or email; % _ \\ escaped)", async () => {
    await call(`/api/admin/email-log?vacancyId=${VACANCY}&applicationId=${APP}&q=${encodeURIComponent(" ana_50% ")}`);
    const { sql, params } = listQuery();
    expect(params.slice(4, 7)).toEqual([VACANCY, APP, "%ana\\_50\\%%"]);
    expect(sql).toContain("($7::text is null or applicant_name ilike $7::text or email ilike $7::text)");
  });

  it("paging: page 3 of 10 → offset 20; a pageSize above 50 is clamped", async () => {
    await call("/api/admin/email-log?page=3&pageSize=10");
    expect(listQuery().params.slice(7)).toEqual([10, 20]);
    queries = [];
    const res = await call("/api/admin/email-log?pageSize=500");
    expect(res.body.meta.pageSize).toBe(50);
  });

  it("bad filters → 400: an unknown status, a malformed or impossible date, from after to, a bad id", async () => {
    for (const path of [
      "/api/admin/email-log?status=delivered",
      "/api/admin/email-log?from=05-12-2026",
      "/api/admin/email-log?from=2026-13-45", // not a calendar date: 400 here, never a 500 from the ::date cast
      "/api/admin/email-log?to=2026-02-30",
      "/api/admin/email-log/export.csv?from=2026-13-45",
      "/api/admin/email-log?from=2026-12-06&to=2026-12-05",
      "/api/admin/email-log?vacancyId=abc",
    ]) {
      expect((await call(path)).status).toBe(400);
    }
    expect(queries).toEqual([]);
  });

  it("never the notice message or the client company in the SQL", async () => {
    await call("/api/admin/email-log");
    for (const { sql } of queries) {
      expect(sql).not.toMatch(/n\.message|company/i);
    }
  });
});

// ---------------------------------------------------------------- CSV

describe("GET /api/admin/email-log/export.csv", () => {
  const CSV_ROW = {
    created: "2026-12-05 09:00", sent: "2026-12-05 09:01", applicantName: "Ana Cruz", jobTitle: "Cashier",
    title: "Interview scheduled: Cashier", delivery: "sent", attempts: 1, errorCode: null,
  };

  it("the header, one quoted line per row, PH times from SQL, BOM, CRLF; a file name and no caching", async () => {
    csvRows = [CSV_ROW, { ...CSV_ROW, applicantName: 'Ben "BJ" Reyes', delivery: "failed", attempts: 3, errorCode: "EAUTH 535", sent: null }];
    const res = await call("/api/admin/email-log/export.csv?status=failed");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="vera-email-log-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.text).toBe(
      "﻿" +
        '"Created","Sent","Applicant","Job","Update","Delivery","Attempts","Error"\r\n' +
        '"2026-12-05 09:00","2026-12-05 09:01","Ana Cruz","Cashier","Interview scheduled: Cashier","Sent","1",""\r\n' +
        '"2026-12-05 09:00","","Ben ""BJ"" Reyes","Cashier","Interview scheduled: Cashier","Failed","3","EAUTH 535"\r\n',
    );
    const { sql, params } = queries.find((q) => q.sql.includes('as "created"'));
    expect(sql).toContain("to_char(created_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI') as \"created\"");
    expect(sql).toContain("limit $8");
    expect(params).toEqual(["expired before sending", "failed", null, null, null, null, null, 5000]);
  });

  it("owner: no Email column, and no '@' anywhere for sample rows (data minimization); never the message or company", async () => {
    csvRows = [CSV_ROW, { ...CSV_ROW, applicantName: "Cara Lim" }];
    const res = await call("/api/admin/email-log/export.csv");
    expect(res.text.split("\r\n")[0]).not.toMatch(/email/i);
    expect(res.text).not.toContain("@");
    const { sql } = queries.find((q) => q.sql.includes('as "created"'));
    const selectList = sql.slice(sql.indexOf("select to_char"), sql.indexOf("from log"));
    expect(selectList).not.toMatch(/\bemail\b|message|company/i);
  });

  it("formula injection: a cell starting with = + - @, a tab or a CR is prefixed with ' (and still quoted)", async () => {
    csvRows = [
      { ...CSV_ROW, applicantName: "=HYPERLINK(\"http://x\")", jobTitle: "+1", title: "-2 days", errorCode: "@SUM(A1)" },
      { ...CSV_ROW, applicantName: "\tTab", jobTitle: "\rCR" },
    ];
    const lines = (await call("/api/admin/email-log/export.csv")).text.split("\r\n");
    expect(lines[1]).toBe('"2026-12-05 09:00","2026-12-05 09:01","\'=HYPERLINK(""http://x"")","\'+1","\'-2 days","Sent","1","\'@SUM(A1)"');
    expect(lines[2].startsWith('"2026-12-05 09:00","2026-12-05 09:01","\'\tTab","\'\rCR"')).toBe(true);
  });

  it("the filters apply to the export; from after to → 400", async () => {
    await call(`/api/admin/email-log/export.csv?vacancyId=${VACANCY}&from=2026-12-01&to=2026-12-02&q=ana`);
    expect(queries.find((q) => q.sql.includes('as "created"')).params).toEqual(["expired before sending", null, "2026-12-01", "2026-12-02", VACANCY, null, "%ana%", 5000]);
    expect((await call("/api/admin/email-log/export.csv?from=2026-12-03&to=2026-12-02")).status).toBe(400);
  });
});

// ---------------------------------------------------------------- roles (A14)

describe("roles", () => {
  it("applicant → 403 on the log and the export; nothing read", async () => {
    role = "applicant";
    expect((await call("/api/admin/email-log")).status).toBe(403);
    expect((await call("/api/admin/email-log/export.csv")).status).toBe(403);
    expect(queries).toEqual([]);
  });

  it.each(["hr", "admin"])("%s reads the log and exports it", async (r) => {
    role = r;
    expect((await call("/api/admin/email-log")).status).toBe(200);
    expect((await call("/api/admin/email-log/export.csv")).status).toBe(200);
  });
});

// ---------------------------------------------------------------- lib/csv.js

describe("csvCell / toCsv", () => {
  it.each([
    [null, '""'],
    [undefined, '""'],
    [0, '"0"'],
    ["plain", '"plain"'],
    ['a "quote"', '"a ""quote"""'],
    ["a,b\nc", '"a,b\nc"'],
    ["=1+1", "\"'=1+1\""],
    ["+63 917", "\"'+63 917\""],
    ["-5", "\"'-5\""],
    ["@cmd", "\"'@cmd\""],
    ["\t=1", "\"'\t=1\""],
    ["\r=1", "\"'\r=1\""],
    ["a=b", '"a=b"'],
  ])("%j → %s", (value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });

  it("BOM + CRLF lines + a final CRLF", () => {
    expect(toCsv(["A", "B"], [[1, "x"]])).toBe('﻿"A","B"\r\n"1","x"\r\n');
  });
});
