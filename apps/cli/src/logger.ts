import {
  type ClockPort,
  DEBUG_LOG_FIELDS,
  LOG_FIELDS,
  LogEvent,
  type LogLevel,
  REDACTED,
  systemClock,
} from "@aa/core";

/**
 * Own JSONL logger (BUILD-SPEC, Package decisions: no pino, no worker threads).
 * Every field passes the redaction allow-list from @aa/core before it is written:
 * - a key that is not allow-listed is dropped, and only the number of dropped keys is logged
 *   as `redactedKeys` (key names can themselves be data, such as a map keyed by file name);
 * - an allow-listed key whose value fails its schema is kept with the value "[redacted]";
 * - nested objects and arrays never pass; errors are reduced to `{ name, code }`.
 * `debug` adds the debug level and a few more allow-listed keys; redaction stays on.
 */

export type LogFields = Readonly<Record<string, unknown>>;
type FieldAllowList = typeof LOG_FIELDS;

export interface LogSink {
  write(line: string): unknown;
}

export interface LoggerOptions {
  readonly sink?: LogSink;
  readonly debug?: boolean;
  readonly clock?: ClockPort;
}

export type Logger = Readonly<Record<LogLevel, (event: string, fields?: LogFields) => void>>;

const LEVEL_RANK: Readonly<Record<LogLevel, number>> = { debug: 0, info: 1, warn: 2, error: 3 };

export function redactFields(
  fields: LogFields,
  allowList: FieldAllowList,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  let redactedKeys = 0;
  for (const [key, value] of Object.entries(fields)) {
    const schema = allowList.get(key);
    if (schema === undefined) {
      redactedKeys += 1;
      continue;
    }
    const parsed = schema.safeParse(value);
    safe[key] = parsed.success ? parsed.data : REDACTED;
  }
  if (redactedKeys > 0) safe.redactedKeys = redactedKeys;
  return safe;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const { sink = process.stderr, debug = false, clock = systemClock } = options;
  const allowList = debug ? DEBUG_LOG_FIELDS : LOG_FIELDS;
  const minRank = debug ? LEVEL_RANK.debug : LEVEL_RANK.info;

  const log =
    (level: LogLevel) =>
    (event: string, fields: LogFields = {}) => {
      if (LEVEL_RANK[level] < minRank) return;
      const line = {
        at: clock.now().toString(),
        level,
        event: LogEvent.safeParse(event).success ? event : REDACTED,
        ...redactFields(fields, allowList),
      };
      sink.write(`${JSON.stringify(line)}\n`);
    };

  return { debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") };
}
