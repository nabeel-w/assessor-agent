import {
  type ClockPort,
  DEBUG_LOG_FIELDS,
  INVALID_LOG_EVENT,
  LOG_FAILED_LINE,
  LOG_FIELDS,
  LogEvent,
  type LogFieldAllowList,
  type LogLevel,
  logFieldSchema,
  REDACTED,
  systemClock,
} from "@aa/core";

/**
 * Own JSONL logger (BUILD-SPEC, Package decisions: no pino, no worker threads).
 * Every field passes the redaction allow-list from @aa/core before it is written:
 * - a key that is not allow-listed is dropped, and only the number of dropped keys is logged
 *   as `redactedKeys` (key names can themselves be data, such as a map keyed by file name);
 * - an allow-listed key whose value fails its schema is kept with the value "[redacted]";
 * - nested objects and arrays never pass; errors are reduced to `{ name, code }`;
 * - the event must be one of the closed set `LogEvent`; any other value is written as
 *   "log.invalid_event".
 * `debug` adds the debug level and a few more allow-listed keys; redaction stays on.
 * A log call never throws: if building the line throws (a getter, a Proxy trap, the clock), the
 * fixed line `{"level":"error","event":"log.failed"}` is written instead, and an error from the
 * sink itself is swallowed.
 */

export type LogFields = Readonly<Record<string, unknown>>;

export interface LogSink {
  write(line: string): unknown;
}

export interface LoggerOptions {
  readonly sink?: LogSink;
  readonly debug?: boolean;
  readonly clock?: ClockPort;
}

export type Logger = Readonly<Record<LogLevel, (event: LogEvent, fields?: LogFields) => void>>;

const LEVEL_RANK: Readonly<Record<LogLevel, number>> = { debug: 0, info: 1, warn: 2, error: 3 };

export function redactFields(
  fields: LogFields,
  allowList: LogFieldAllowList,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  let redactedKeys = 0;
  for (const [key, value] of Object.entries(fields)) {
    const schema = logFieldSchema(allowList, key);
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

  const buildLine = (level: LogLevel, event: unknown, fields: LogFields): string => {
    try {
      const known = LogEvent.safeParse(event);
      const line = {
        at: clock.now().toString(),
        level,
        event: known.success ? known.data : INVALID_LOG_EVENT,
        ...redactFields(fields, allowList),
      };
      return `${JSON.stringify(line)}\n`;
    } catch {
      return LOG_FAILED_LINE;
    }
  };

  const log =
    (level: LogLevel) =>
    (event: LogEvent, fields: LogFields = {}) => {
      if (LEVEL_RANK[level] < minRank) return;
      try {
        sink.write(buildLine(level, event, fields));
      } catch {
        // A logger on the crash path must never throw into its caller; a failing sink is ignored.
      }
    };

  return { debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") };
}
