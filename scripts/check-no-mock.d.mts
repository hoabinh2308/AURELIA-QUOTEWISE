export interface AllowlistEntry {
  file: string;
  reason: string;
}

export interface NoMockViolation {
  file: string;
  line: number;
  rule: string;
  detail: string;
}

export const DEFAULT_ALLOWLIST: AllowlistEntry[];

export function scanWorkspace(
  rootDir: string,
  allowlist?: AllowlistEntry[]
): { violations: NoMockViolation[]; scannedCount: number };
