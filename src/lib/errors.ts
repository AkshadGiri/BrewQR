export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  unauthorized: (m = "Please sign in to continue") => new AppError("UNAUTHORIZED", m, 401),
  forbidden: (m = "You do not have permission for this action") => new AppError("FORBIDDEN", m, 403),
  notFound: (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`, 404),
  conflict: (code: string, m: string) => new AppError(code, m, 409),
  invalid: (m: string, details?: unknown) => new AppError("VALIDATION_ERROR", m, 422, details),
  payment: (code: string, m: string, status = 402) => new AppError(code, m, status),
};
