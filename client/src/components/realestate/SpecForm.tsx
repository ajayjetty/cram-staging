/**
 * The check-what-I-read form, drawn from a document's spec.
 *
 * One component for every document type, because the spec already says what each one
 * needs (server/verticals/realestate/docSpecs.ts). A blank that matters is marked, so the
 * broker's eye goes to the six gaps rather than the sixty filled fields.
 *
 * Values are held as the broker types them (strings) and cleaned to their types only when
 * the document is made, by the same cleaner intake uses. "$1.2M" stays readable while it is
 * being edited and still lands as a number.
 */
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2 } from "lucide-react";
import type { Field } from "../../../../server/verticals/realestate/docSpecs";
import { isBlank } from "../../../../server/verticals/realestate/docSpecs";

type Values = Record<string, unknown>;

/** A value as the form shows it: numbers and lists become editable text. */
export function toFormValues(fields: Field[], raw: Values | null | undefined): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = raw?.[f.key];
    if (f.type === "rows") {
      out[f.key] = Array.isArray(v) ? v.map((r) => toFormValues(f.columns ?? [], r as Values)) : [];
    } else if (f.type === "list") {
      out[f.key] = Array.isArray(v) ? v.join("\n") : typeof v === "string" ? v : "";
    } else if (f.type === "numlist") {
      out[f.key] = Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "";
    } else {
      out[f.key] = v === null || v === undefined ? "" : String(v);
    }
  }
  return out;
}

export function SpecForm({
  fields, values, onChange, dense = false,
}: {
  fields: Field[];
  values: Values;
  onChange: (next: Values) => void;
  dense?: boolean;
}) {
  const set = (key: string, v: unknown) => onChange({ ...values, [key]: v });
  const scalars = fields.filter((f) => f.type !== "rows");
  const tables = fields.filter((f) => f.type === "rows");

  return (
    <div className="space-y-4">
      <div className={`grid gap-x-3 gap-y-2.5 ${dense ? "" : "sm:grid-cols-2"}`}>
        {scalars.map((f) => {
          const blank = isBlank(values[f.key]);
          const flag = blank && (f.required || f.important);
          const wide = f.type === "longtext" || f.type === "list";
          return (
            <label key={f.key} className={`block min-w-0 ${wide && !dense ? "sm:col-span-2" : ""}`}>
              <span className={`mb-1 flex items-center gap-1.5 text-xs ${flag ? "text-amber-400" : "text-muted-foreground"}`}>
                {f.label}{f.required ? " *" : ""}
                {flag && <span className="rounded bg-amber-500/10 px-1 text-[10px]">{f.required ? "needed" : "not found"}</span>}
              </span>
              {f.type === "enum" ? (
                <div className="flex flex-wrap gap-1">
                  {(f.options ?? []).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => set(f.key, values[f.key] === v ? "" : v)}
                      className={`rounded-full border px-2.5 py-1 text-xs ${values[f.key] === v ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-secondary"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : f.type === "longtext" || f.type === "list" ? (
                <Textarea
                  rows={f.type === "list" ? 3 : 2}
                  value={String(values[f.key] ?? "")}
                  placeholder={f.type === "list" ? `One per line${f.hint ? `, ${f.hint}` : ""}` : f.hint}
                  onChange={(e) => set(f.key, e.target.value)}
                  className="text-sm"
                />
              ) : (
                <Input
                  value={String(values[f.key] ?? "")}
                  placeholder={f.hint}
                  inputMode={f.type === "number" || f.type === "percent" ? "decimal" : undefined}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={`h-9 text-sm ${flag ? "border-amber-500/50" : ""}`}
                />
              )}
            </label>
          );
        })}
      </div>

      {tables.map((f) => (
        <RowsEditor key={f.key} field={f} rows={(values[f.key] as Values[]) ?? []} onChange={(rows) => set(f.key, rows)} />
      ))}
    </div>
  );
}

function RowsEditor({ field, rows, onChange }: { field: Field; rows: Values[]; onChange: (rows: Values[]) => void }) {
  const cols = field.columns ?? [];
  const flat = cols.filter((c) => c.type !== "rows");
  const nested = cols.filter((c) => c.type === "rows");
  const blankRow = () => toFormValues(cols, {});
  const flag = !rows.length && (field.required || field.important);

  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between">
        <span className={`text-xs ${flag ? "text-amber-400" : "text-muted-foreground"}`}>
          {field.label} · {rows.length}{flag ? ", none found" : ""}
        </span>
        <button type="button" onClick={() => onChange([...rows, blankRow()])} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <Plus className="h-3 w-3" /> Add
        </button>
      </div>
      {rows.length > 0 && (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  {flat.map((c) => <th key={c.key} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{c.label}</th>)}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-border align-top">
                    {flat.map((c) => (
                      <td key={c.key} className="p-1">
                        <input
                          value={String(r[c.key] ?? "")}
                          placeholder={c.hint}
                          onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, [c.key]: e.target.value } : x)))}
                          className={`w-full min-w-[80px] rounded border bg-transparent px-1.5 py-1 outline-none focus:border-primary/60 ${c.required && isBlank(r[c.key]) ? "border-amber-500/50" : "border-transparent hover:border-border"}`}
                        />
                      </td>
                    ))}
                    <td className="p-1">
                      <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove row" className="rounded p-1 text-muted-foreground hover:text-red-400">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {nested.length > 0 && rows.map((r, i) => (
            <div key={i} className="ml-3 border-l border-border pl-3">
              <p className="mb-1 truncate text-[11px] text-muted-foreground">{String(r[flat[0]?.key] ?? `Row ${i + 1}`) || `Row ${i + 1}`}</p>
              {nested.map((n) => (
                <RowsEditor
                  key={n.key}
                  field={n}
                  rows={(r[n.key] as Values[]) ?? []}
                  onChange={(sub) => onChange(rows.map((x, j) => (j === i ? { ...x, [n.key]: sub } : x)))}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
