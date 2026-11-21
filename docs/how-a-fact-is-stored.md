# How Cram stores a fact

Most CRMs keep what you tell them as notes. Cram keeps each fact in a real database column with its type. This page shows what that means with one example from the demo data.

## One fact, four parts

The demo has a space for lease at 88 Kestrel Way, Suite A, with an asking rent of $3.25 per square foot per month, NNN. That rent is not stored as the text "$3.25 NNN". It is stored as:

| Part | Value | Why it is kept |
|---|---|---|
| The value | `3.25` | A number, so it can be compared and sorted |
| The unit | US dollars per square foot per month | So a yearly figure is never mixed with a monthly one |
| The basis | NNN | So a net rent is never compared with a gross one as if they were the same |
| The words as said | "$3.25 NNN" | So you can always see what was actually written or said |

When the value came from a file, the page it was on and the file it came from are kept too.

## The kinds of fact

Every field of every record has a kind. The main ones:

| Kind | Example |
|---|---|
| Integer | 44 parking spaces |
| Number | 3.25 |
| Money | $3.25, with its unit and basis |
| Date | 2027-01-15 |
| Date and time | 2027-01-15 at 3:00 pm, in the account's time zone |
| Choice | Retail, from a fixed list |
| Yes or no | Has a grease trap: yes |
| Text | A suite name |
| His own words | A sentence kept exactly as it was said |
| Reference | A link to another record, stored as a real foreign key |
| Object | A small structured value |
| List | Several values of one kind |

## A date remembers how exact it was

"Spring" is not a day. When someone says a client must move in "by spring", Cram keeps the date with its precision (a season) and the day it was said. Precision can be a day, a month, a season, a quarter, a half, a third or a year. It never invents the first of the month for you.

## Not stated is not zero

A value the file or the person did not give is stored as "not stated". It is never guessed and never stored as zero or an empty string. A search that filters on a field also tells you how many records have no value for that field, so "none match" is never confused with "we do not know".

## A fact that fits no field

You can add a typed field from the chat with no code: "it has 400 amp service" can become a new integer field with the unit amps, on every listing. Where that does not fit, the fact goes into an extras store that must say which existing field it is close to, or why it is new.

## A stored value is not written over

When a new value disagrees with what is on file, the store does not replace it silently. The disagreement comes back as a question. When you do change a value, the change log keeps the value before, the value after, who asked and the sentence that asked for it, and the change can be undone.

Trust order when two sources disagree: your own words first, then the newer file, then a flyer over a report.

## Links are facts too

A link between two records (this contact is the broker on that deal) is a reference fact, stored as a foreign key, with the role kept in your own words and as a role kind. Removing a link marks it removed. It is not deleted.

## One contract per kind of record

Each kind of record (a contact, a space, a deal) is one definition that names its table, its account column and its facts. The forms the model fills, the search filters, the read shape and the rules are generated from that one definition. There is no second place to keep in step.

## Where the code is

- `server/entities/defineEntity.ts`: the contract
- `server/entities/facts.ts`: the kinds of fact
- `server/entities/units.ts` and `stated.ts`: units, basis and the words as said
- `server/entities/datePrecision.ts`: how exact a date was
- `server/entities/store.ts`: the store, the change log and undo
- `server/records/linkKinds.ts`: links

## Limits today

- A new kind of record needs code: a contract, a table and a migration. Defining one from a file with no code is on the roadmap for August 2027.
- A season turned into a calendar day is unreliable. See KNOWN_ISSUES.md.
- Two places can hold an extra fact (a custom field and the extras store). That overlap is known.
