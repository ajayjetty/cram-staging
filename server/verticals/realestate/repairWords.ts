/**
 * A REPAIR'S ISSUE IN A SENTENCE OF OURS (the test lane on live, 10-09: "Recorded on the The loading door won't
 * close" and "#7 the The loading door"). The issue is his own words, kept as he gave them. Our sentences put "the"
 * in front of it; when his words already begin with an article, ours is not added. Checked on the stored text as
 * written, nothing read for meaning, and his words are never changed.
 */
const ARTICLES = ["the ", "a ", "an "];

export function theIssue(issue: string): string {
  const said = issue.trim();
  const low = said.toLowerCase();
  return ARTICLES.some((a) => low.startsWith(a)) ? said : `the ${said}`;
}
