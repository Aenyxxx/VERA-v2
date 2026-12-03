// MAT-06 in the API (v2 decision 50 Part B): the skills bank as a lookup index, and the mapping of a version's chips.
// The rule itself is the VERA-ALGO[MAT-06] block in packages/shared/src/skillMapping.js (the web labels chips with it).
import { buildSkillIndex, mapSkills } from "@vera/shared";

import { pool } from "../db/pool.js";

/** Active skills and the aliases of active skills (an inactive skill is not offered for new picks, 50A). */
export async function loadSkillIndex(db = pool) {
  const [skills, aliases] = await Promise.all([
    db.query('select s.skill_id as "skillId", s.name from public.skill s where s.is_active'),
    db.query(
      `select a.skill_id as "skillId", a.alias from public.skill_alias a
         join public.skill s on s.skill_id = a.skill_id
        where s.is_active`,
    ),
  ]);
  return buildSkillIndex({ skills: skills.rows, aliases: aliases.rows });
}

/** The chips mapped with the bank as it is now: { skills (the matching list), mapped, unmapped }. */
export async function mapChips(chips, db = pool) {
  return mapSkills(chips, await loadSkillIndex(db));
}
