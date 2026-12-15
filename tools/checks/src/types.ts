/** One rule broken at one place in the repo. `line` is 1-based; 0 means the whole file. */
export interface Violation {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
}

/** What a check returns: its violations and an optional human-readable summary. */
export interface CheckReport {
  readonly violations: readonly Violation[];
  readonly summary?: string;
}
