/**
 * Structured JSON logger — the single emitter used across both the Worker
 * and the SPA. Every call produces one JSON object with a fixed shape so
 * Cloudflare Workers Logs can index every field out of the box:
 *
 *   log.info('message_sent', { event_id, conversation_id });
 *   // → {"level":"info","event":"message_sent","timestamp":"…",
 *   //    "request_id":"…","actor_id":"…","event_id":"…",
 *   //    "conversation_id":"…"}
 *
 * Correlation fields (`request_id`, `actor_id`, …) are pulled from a
 * pluggable reader registered at boot via `setLogContextReader`. In the
 * Worker the reader returns the AsyncLocalStorage store; in the browser
 * nothing registers and the fields are simply absent. No other code path
 * threads correlation state — every business log line is one call.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;
export type LogContextReader = () => LogFields | undefined;

let contextReader: LogContextReader | undefined;

/** Install the request-context reader. Called once at Worker boot. */
export function setLogContextReader(reader: LogContextReader): void {
  contextReader = reader;
}

function emit(level: LogLevel, event: string, fields?: LogFields): void {
  const entry = {
    level,
    event,
    timestamp: new Date().toISOString(),
    ...(contextReader?.() ?? {}),
    ...fields,
  };
  // Route to the console method matching the severity — Workers Logs uses
  // this to classify the record. `log`/`info` → info, others obvious.
  switch (level) {
    case 'debug':
      console.debug(entry);
      return;
    case 'info':
      console.info(entry);
      return;
    case 'warn':
      console.warn(entry);
      return;
    case 'error':
      console.error(entry);
      return;
  }
}

export const log = {
  debug: (event: string, fields?: LogFields) => emit('debug', event, fields),
  info: (event: string, fields?: LogFields) => emit('info', event, fields),
  warn: (event: string, fields?: LogFields) => emit('warn', event, fields),
  error: (event: string, fields?: LogFields) => emit('error', event, fields),
};
