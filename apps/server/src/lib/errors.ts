/**
 * Errors surfaced to agents. `code` is stable and machine-readable; `hint` tells the agent what to do next.
 * Agents act on hints, so every hint should be an instruction, not a description.
 */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public hint?: string,
    public status = 400,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
  toJSON() {
    return { code: this.code, message: this.message, hint: this.hint, details: this.details };
  }
}

export const notFound = (what: string, id: string) => new AppError("not_found", `${what} ${id} not found on this account`, `List ${what}s first to get a valid id.`, 404);
