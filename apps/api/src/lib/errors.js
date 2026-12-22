// API errors. The errorHandler turns them into { error: { code, message, details? } } (TRD §4).
import { CONNECTION_MESSAGE } from "./connectionErrors.js";

export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const validationError = (message = "Invalid request", details) =>
  new AppError(400, "VALIDATION_ERROR", message, details);
export const unauthenticated = (message = "Please sign in again") => new AppError(401, "UNAUTHENTICATED", message);
export const forbidden = (message = "You do not have access to this action") => new AppError(403, "FORBIDDEN", message);
export const notFound = (message = "Not found") => new AppError(404, "NOT_FOUND", message);
export const conflict = (message, details) => new AppError(409, "CONFLICT", message, details);
export const businessRule = (message, details) => new AppError(422, "BUSINESS_RULE", message, details);
export const svcUnavailable = (message = "The resume service is unavailable. Try again later.") =>
  new AppError(503, "SVC_UNAVAILABLE", message);
// Item 87: the network to the database, Supabase Auth or Storage failed or was too slow (never a 401: nobody is
// signed out because of a bad connection). `message` = CHECK_SAVED_MESSAGE when a write may be saved with its answer lost.
export const connectionProblem = (message = CONNECTION_MESSAGE) => new AppError(503, "CONNECTION", message);
// Decision 53: Google Calendar could not do what was asked (not connected, reconnect needed, unreachable).
export const calendarUnavailable = (message) => new AppError(502, "CALENDAR_UNAVAILABLE", message);
