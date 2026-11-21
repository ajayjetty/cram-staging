/**
 * THE SEARCH BOX A TAB'S LIST CARRIES (New feature 90). The words narrow the rows to those whose
 * own words hold every one of them, case aside. Nothing is fetched: the tab's list as it is.
 */
export function ListSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="mt-5 w-full rounded-lg border border-[var(--shell-line)] bg-[var(--shell-input)] px-3 py-2 text-[14px] outline-none transition placeholder:opacity-35 focus:border-[var(--shell-line-strong)]"
    />
  );
}

/** Every word of the query is in the row's words. Pure. */
export function rowMatches(query: string, ...parts: Array<string | number | null | undefined>): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = parts.filter((p) => p != null && p !== "").join(" ").toLowerCase();
  return words.every((w) => hay.includes(w)); // parse-only: the person's own search box: shows every row holding the typed words; picks nothing
}
