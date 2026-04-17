/**
 * Structured JSON logger.
 *
 * Every call emits one JSON object via `console.*` — Cloudflare Workers Logs
 * automatically indexes every top-level field, so `actor_id`, `request_id`,
 * `duration_ms` etc. become filterable dimensions without regex.
 *
 *     log.info('event_appended', { event_id, conversation_id });
 *
 *     // →  {"level":"info","msg":"event_appended","event_id":"ev_...", ...}
 *
 * Use `.with(fields)` to build a request-scoped child logger whose fields
 * are merged into every subsequent emit:
 *
 *     const reqLog = log.with({ request_id, actor_id });
 *     reqLog.warn('rate_limited', { retry_after: 30 });
 *
 * Keep messages short and stable (`snake_case` verbs/events) and put data in
 * fields — this is what makes them greppable and groupable.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

export class Logger {
  constructor(private readonly base: LogFields = {}) {}

  with(fields: LogFields): Logger {
    return new Logger({ ...this.base, ...fields });
  }

  debug(msg: string, fields?: LogFields): void {
    this.emit('debug', msg, fields);
  }
  info(msg: string, fields?: LogFields): void {
    this.emit('info', msg, fields);
  }
  warn(msg: string, fields?: LogFields): void {
    this.emit('warn', msg, fields);
  }
  error(msg: string, fields?: LogFields): void {
    this.emit('error', msg, fields);
  }

  private emit(level: LogLevel, msg: string, fields?: LogFields): void {
    const entry = { level, msg, ...this.base, ...fields };
    // Route to the matching console method so CF Logs records the correct
    // severity — each method maps to its own Workers Logs level.
    switch (level) {
      case 'debug':
        console.debug(entry);
        return;
      case 'info':
        console.log(entry);
        return;
      case 'warn':
        console.warn(entry);
        return;
      case 'error':
        console.error(entry);
        return;
    }
  }
}

/** Default logger for top-level code outside a request scope. */
export const log = new Logger();
