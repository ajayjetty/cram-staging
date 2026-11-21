/**
 * EVERY ANSWER FORM A MODEL CALL ASKS FOR (structured output, output_config.format), DECLARED WHERE ITS MODULE LOADS (live
 * 10-20, the report reader's layout map: "Enum value 'sq_ft' does not match declared type ['string', 'null']" refused the
 * call before the model ran). A call takes only a declared form (llm.ts OutputSchema is this type), so the build's boot check
 * (scripts/boot-check.ts) sees every one, puts it through the translation to Claude's request and fails on a part Claude's
 * strict mode refuses. A form made from a call's own values (a list of choices) is declared with an example of them.
 *
 * Pure: no database, no model.
 */
import type { JsonSchema } from "./llm";

declare const DECLARED: unique symbol;
/** A form declared here: the one shape a model call's answer form takes. */
export type OutputForm = JsonSchema & { readonly [DECLARED]: true };

const declared: JsonSchema[] = [];

/** A fixed answer form, declared. */
export function outputForm(form: JsonSchema): OutputForm {
  declared.push(form);
  return form as OutputForm;
}

/** An answer form made from a call's own values, declared with an example of them; each call makes its own. */
export function outputFormWith<A>(name: string, build: (a: A) => Record<string, unknown>, example: A, strict?: boolean): (a: A) => OutputForm {
  const of = (a: A) => ({ name, schema: build(a), ...(strict === undefined ? {} : { strict }) });
  declared.push(of(example));
  return (a) => of(a) as OutputForm;
}

/** Every answer form declared by the modules loaded so far. */
export function declaredOutputForms(): readonly JsonSchema[] {
  return declared;
}
