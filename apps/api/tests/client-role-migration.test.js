// Decision 59 (#17, renamed for V2 Q36): static checks of 20261206015000_v2_client_role.sql (the owner applies it;
// Claude never runs SQL). The enum value must be ALONE in its file: Postgres cannot use a new enum value in the
// transaction that adds it, so 20261206016000 and the API's 'client' come after it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { ROLES } from "@vera/shared";
import { describe, expect, it } from "vitest";

const dir = path.join(import.meta.dirname, "../../../supabase/migrations");
const FILE = "20261206015000_v2_client_role.sql";
const sql = readFileSync(path.join(dir, FILE), "utf8").replace(/--.*$/gm, "");
const statements = sql
  .split(";")
  .map((s) => s.replace(/\s+/g, " ").trim())
  .filter(Boolean);

describe(FILE, () => {
  it("runs in one transaction and sorts right after decision 54's file, before 20261206016000", () => {
    expect(sql.trim()).toMatch(/^begin;[\s\S]*commit;$/);
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const at = files.indexOf(FILE);
    expect(files[at - 1]).toBe("20261206014000_v2_competency_profile.sql");
    expect(files[at + 1]).toBe("20261206016000_v2_client_accounts.sql");
  });

  it("holds exactly one statement: the 'client' value on user_role, nothing else", () => {
    expect(statements).toEqual(["begin", "alter type public.user_role add value if not exists 'client'", "commit"]);
    expect(ROLES.CLIENT).toBe("client");
  });

  it("no later migration uses another way to add the role (the trigger reads app_metadata.vera_role unchanged)", () => {
    const later = readdirSync(dir)
      .filter((f) => f.endsWith(".sql") && f > FILE)
      .map((f) => readFileSync(path.join(dir, f), "utf8").replace(/--.*$/gm, ""))
      .join("\n");
    expect(later).not.toMatch(/alter type public\.user_role/);
    expect(later).not.toMatch(/handle_confirmed_auth_user/);
  });
});
