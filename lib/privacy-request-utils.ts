export type EditablePrivacyRequest = {
  status: string;
  identityVerificationStatus: string;
  responseDueAt: Date | null;
  resolutionCode: string | null;
  resolutionSummary: string | null;
};

function timestamp(value: Date | null) {
  return value?.getTime() ?? null;
}

export function isPrivacyRequestUpdateUnchanged(current: EditablePrivacyRequest, next: EditablePrivacyRequest) {
  return current.status === next.status
    && current.identityVerificationStatus === next.identityVerificationStatus
    && timestamp(current.responseDueAt) === timestamp(next.responseDueAt)
    && current.resolutionCode === next.resolutionCode
    && current.resolutionSummary === next.resolutionSummary;
}

/** Converts a UTC timestamp into the browser's local datetime-local value. */
export function toLocalDateTimeInput(value: string | Date | null) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Keeps the stored instant (including seconds) when the local input is unchanged. */
export function resolveLocalDateTimeUpdate(localValue: string, currentValue: string | null) {
  if (localValue === toLocalDateTimeInput(currentValue)) return currentValue ?? "";
  if (!localValue) return "";
  const date = new Date(localValue);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}
