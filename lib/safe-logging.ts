/** Log only error class/code. Error messages and stacks may contain credentials or URLs. */
export function safeErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return "Unexpected failure.";

  const name = /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(error.name) ? error.name : "Error";
  const code = "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code)
    ? error.code
    : null;
  return `Operation failed (${name}${code ? `/${code}` : ""}).`;
}

export function logSafeError(error: unknown): void {
  console.error(safeErrorSummary(error));
}
