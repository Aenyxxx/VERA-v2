// Account roles and statuses (SQL enums user_role, account_status).

export const ROLES = Object.freeze({
  ADMIN: "admin",
  HR: "hr",
  APPLICANT: "applicant",
  // Decision 59: a client company's user (one company, company_user). Last, like the SQL enum value it was added as.
  // Never staff: the admin area, notifyStaff and the interviewer list leave it out.
  CLIENT: "client",
});

/** Roles that use the admin side of VERA (decision 59: never the client). */
export const STAFF_ROLES = Object.freeze([ROLES.ADMIN, ROLES.HR]);

export const ACCOUNT_STATUS = Object.freeze({
  ACTIVE: "active",
  INACTIVE: "inactive",
});

/** FR-AUTH-02: at least 8 characters, at least 1 letter and 1 number (seed:admin, User Management). */
export const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
export const PASSWORD_HINT = "At least 8 characters with a letter and a number";
