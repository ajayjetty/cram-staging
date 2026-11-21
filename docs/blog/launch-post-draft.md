# Draft launch post: Cram, the CRM you talk to

**Draft. Not published. For the owner to edit and approve.** Written in the first person, in his voice. Anything in [square brackets] is for him to fill in or cut.

---

## I am opening the CRM I have been building

For the past [number] months I have been building a CRM that you talk to. Today the code is open, under MIT, and you can run it on your own laptop with one command.

It is called Cram. [Working name. Change if the name changes.]

### What it does

You give it your messy files: a market report as a PDF, a rent roll as a spreadsheet, a flyer. It reads them and pulls out the people, the companies, the places and the numbers. Every number lands in a real field with its unit, its basis and the words it came from. Records are linked to each other.

Then you ask in plain language. "Which spaces fit this client?" "What did we say about the rent?" The answer comes from what is on file, with the source named. When you ask it to do something that leaves your business, like an email, it prepares it and waits for your yes.

It was proven with realtors. It is built as a general tool, with real estate as the first industry module.

### Try it in two minutes

You need Node and pnpm. No keys, no database, no Docker.

```
pnpm install
pnpm demo
```

Open localhost:3000 and sign in with the demo login it prints. The demo data is made up. With no model key, a small built-in stand-in answers a few simple requests so you can see the records, the screens and the wall between accounts. Add your own model key and it becomes the real thing.

### Three things I would not compromise on

1. **One account can never read another.** The database enforces it, it is on by default, and there is a test that tries to break it.
2. **Nothing is sent without a yes.** Every email and text goes through one door that needs a typed approval. An automatic reply is not a yes.
3. **It does not make things up quietly.** A read that failed is said as failed. A number the turn did not read is cut from the reply.

### What is still broken

I would rather tell you than have you find out.

- It is slow with a real model. Answers have taken 20 seconds to two minutes, and reading a new report layout takes several minutes.
- In older parts of the code, a failed read can still look like "nothing on file".
- The inbox, phone answering and front of house modules are in the repo and switched off. I have not proven them, so they do not run until you switch them on.
- The Docker setup is written and I have not run it yet. [Remove this line once it has been run.]
- I removed 59 test files that did not pass on the cleaned code, and listed them. Rewriting them is open work.

The full list is in KNOWN_ISSUES.md. It is long, and it is honest.

### Why open, and why MIT

I want anyone who wants to build with AI to have a finished thing to start from, not a demo. MIT means you can take it, change it and sell what you build on it. That will not change.

Cram is the first app on OpenJetty, which is my attempt at a shelf of finished open-source AI apps you can actually run. [Link.]

### What is next

There is a 12-month roadmap and a list of 200 tasks in the repo. The short version: make the core trustworthy, lift file reading and form filling into modules you can use alone, support any model, prove the inbox, and add analysis over time.

If you try it and something breaks, open an issue. If you build something on it, tell me. [Contact.]

[Name]

---

## Notes for the owner, not for publishing

- Every claim above is true of the repo on 2026-11-21 except the lines in square brackets, which need you.
- Before publishing: your own real-name sweep, the hand test in MANUAL_TEST.md, one run of `docker compose up`, and a first public repo with no history.
- The month count, the link and the contact are yours to add.
- This post never calls the product a receptionist or a chatbot, and it should stay that way.
