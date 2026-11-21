# Draft: Why a failed read must never look like "none"

**Draft. Not published. For the owner to edit and approve.**

---

Here is a bug that looks like nothing.

You ask your CRM, "do we have any deals with this client?" The database is busy, or a column was renamed, or a connection dropped. The read fails. The code catches the error, returns an empty list, and the assistant says, kindly and with confidence: "There are no deals with this client."

Nothing crashed. No error was shown. And the answer is wrong in the worst possible way, because it is the answer you were most likely to believe.

## The line of code behind it

It usually looks like this:

```
const deals = await readDeals(clientId).catch(() => []);
```

It is written with good intentions. Nobody wants a screen to fall over because one optional read failed. But this line makes two very different things look the same:

- we looked, and there is nothing;
- we could not look.

For a chart on a dashboard, that may be fine. For an assistant that answers in sentences, it is not. A person reads "there are none" as a fact about their business.

## What we do instead

In Cram we hold to three rules.

**1. A failed read is said as failed.** The read tool that the chat uses either throws, or answers in words that say it could not be read. It never answers "none on file" when it did not get an answer. We test this by breaking the table on purpose: for each of the ten main reads, the test makes the table unreadable, runs the read, and fails if the reply says or implies "none".

**2. Where an empty answer really is right, the code says why.** A missing logo should not stop a page. For those places there is one helper, `optionalRead`, that takes a short description of what was being read. The failure is logged with that description, and then the empty value is used. It is still empty, but it is no longer silent.

**3. The count can only go down.** A small build check counts the places where an error is turned into an empty answer with nothing said. The number is written in a file. If a change raises it, the build fails. When we started counting there were 137. About 60 of those turned out to be checks on whether a piece of text is a URL or JSON, which is not a read at all. Of the rest, 47 now log what failed, and 30 are still silent. [Update the numbers on the day.]

## What this does not fix

It would be easy to stop here and sound finished. We are not.

- An assistant can still say "it is not there" when it simply searched for the wrong thing. That is a different failure, and our guards do not catch it yet.
- Logging a failure is better than hiding it, but the person asking still gets an empty answer in those places. The real fix is to tell them.
- A test that breaks a table proves the wiring. It does not prove that a real model, reading a real failure message, will word it well. Only real use shows that.

All of this is listed in the project's known issues, because a list you can read is worth more than a claim you have to trust.

## The general lesson

If you are building anything where a model answers questions from your data, go and search your code for `.catch(() => [])`. Each one is a place where your product can say "no" when the truth is "I do not know".

Those are not the same answer. Your users deserve to know which one they got.

---

Notes for the owner: the number 137 was counted on 2026-11-21 by `scripts/check-failed-read-count.mjs` in its first form. Check the current number before publishing. Nothing here names a customer.
