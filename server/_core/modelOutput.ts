/**
 * NO NUMBER OF OURS CUTS A REPLY (the owner's standing rule, 10-13; the desk's order 3): a call that names no cap gets
 * its model's own output maximum, from the models overview: 128K tokens for every current Claude model; 64K for the
 * older Haiku 4.5, Sonnet 4.x and Opus 4.5, 32K for Opus 4.1 and earlier. A cap is only a limit: nothing more is paid
 * unless it is written. A reply that reaches it still comes back marked "length", for its caller to say.
 */
export const CLAUDE_MAX_OUTPUT = 128_000;

/** The model's own output maximum, by its id (dated or not). Pure. */
export function modelMaxOutput(model: string): number {
  // parse-only: model id format
  const m = model.trim().toLowerCase().replace(/^anthropic\//, "").replace(/\./g, "-");
  // parse-only: model id format
  if (/^claude-opus-4(-[0-1])?(-\d{8})?$|^claude-(3|opus-4-0)/.test(m)) return 32_000;
  // parse-only: model id format
  if (/^claude-(haiku-4|sonnet-4|opus-4-5)/.test(m)) return 64_000;
  return CLAUDE_MAX_OUTPUT;
}
