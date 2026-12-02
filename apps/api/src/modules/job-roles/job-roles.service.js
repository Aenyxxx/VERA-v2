// Decision 51: job roles (p8 "Job roles and skills"). Required on every new vacancy; decisions 47 (filters) and 57
// (reports) group by them. There is no delete: a role is deactivated (no longer offered for new vacancies or
// templates; vacancies and templates that use it keep it).
import { withTransaction } from "../../db/tx.js";
import { conflict, notFound } from "../../lib/errors.js";

import { findJobRoleRow, insertJobRole, listJobRoles, renameJobRole, setJobRoleActive } from "./job-roles.repository.js";

const duplicateRole = () =>
  conflict("A job role with this name already exists.", [{ path: "name", message: "A job role with this name already exists." }]);

/** 23505 from job_role_name_key (unique on lower(name)) → 409. */
function uniqueViolation(error) {
  return error.code === "23505" && error.constraint === "job_role_name_key" ? duplicateRole() : error;
}

export const getJobRoles = (query) => listJobRoles(query);

async function getJobRole(jobRoleId) {
  const role = await findJobRoleRow(jobRoleId);
  if (!role) throw notFound("Job role not found.");
  return role;
}

export async function createJobRole({ name }, userId) {
  try {
    const jobRoleId = await withTransaction(userId, (client) => insertJobRole(client, { name, createdBy: userId }));
    return getJobRole(jobRoleId);
  } catch (error) {
    throw uniqueViolation(error);
  }
}

export async function editJobRole(jobRoleId, { name }, userId) {
  try {
    await withTransaction(userId, async (client) => {
      if (!(await renameJobRole(client, jobRoleId, name))) throw notFound("Job role not found.");
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
  return getJobRole(jobRoleId);
}

export async function changeJobRoleStatus(jobRoleId, { isActive }, userId) {
  await withTransaction(userId, async (client) => {
    if (!(await setJobRoleActive(client, jobRoleId, isActive))) throw notFound("Job role not found.");
  });
  return getJobRole(jobRoleId);
}
