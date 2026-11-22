# Manual test

A hand test of Cram from nothing to a working demo. Follow it top to bottom and tick each box. It takes about 20 minutes. Parts 1 to 6 need no keys. Part 7 needs your own model key and is optional.

If a step does not do what it says, stop and write down the step number and what you saw.

## Before you start

- [ ] Node 22 and pnpm 10 are installed (`node -v`, `pnpm -v`).
- [ ] There is no `.env` file in the folder and no `data` folder. (If there is a `data` folder from an earlier run, delete it.)

## Part 1: start from nothing

1. [ ] Run:

   ```bash
   pnpm install
   ```

2. [ ] Run:

   ```bash
   pnpm demo
   ```

3. [ ] The terminal says, in this order: the local database is ready; a new database is being built; about 237 tables were made; the account wall statements were applied; the demo data was loaded (6 contacts, 9 buildings and 10 spaces, 3 client searches, a second account).
4. [ ] It prints two demo logins, `demo@example.com` and `second@example.com`, with one password. The same lines are in `data/demo-login.txt`.
5. [ ] It says `Server running on http://localhost:3000/` and `the wall is ON`.

## Part 2: sign in and look

6. [ ] Open http://localhost:3000. The page says "The CRM you talk to."
7. [ ] Press "Sign in to the demo". Sign in as `demo@example.com` with the printed password.
8. [ ] You land on the chat: "What needs doing?" with a list of screens on the left.
9. [ ] The panel on the right lists spaces opening soon, each with the client it suits (for example a space in Belmont for Larch Bakery).

## Part 3: talk to it (stand-in model)

10. [ ] Press the **Show my contacts** button above the message box. A chip "9 contacts" appears within a few seconds.
11. [ ] Click the chip. A card lists nine contacts. Six are people with an `example.com` email and a `650-555-01xx` number. Three are companies (Wrenfield Coffee, Kestrel Robotics, Larch Bakery).
12. [ ] Press **Show my buildings**. A chip for 9 buildings appears. The card lists nine addresses in San Carlos, Redwood City and Belmont.
13. [ ] Press **Show my searches**. A chip "3 client searches" appears.
14. [ ] Press **Add a sample contact**. A card for Priya Nair appears.
15. [ ] Press **Show my contacts** again. There are now 10, and Priya Nair has her email.
16. [ ] Type `what should I do next week?`. The reply says it is the built-in stand-in, points to the buttons, and tells you to add your own model key. It does not invent an answer.

## Part 4: the wall between accounts

17. [ ] Open Settings in the left list and press "Sign out".
18. [ ] Sign in as `second@example.com` with the same password.
19. [ ] Press **Show my contacts**. The chip says "1 contact": Wen Ashby. None of the first account's ten contacts are there.
20. [ ] Open Properties and Clients in the left list. Both are empty ("No buildings on file yet", "0 clients"). Customers shows Wen Ashby only.

## Part 5: modules that are off

21. [ ] In a second terminal, run:

    ```bash
    curl -i -X POST http://localhost:3000/api/twilio/voice
    ```

    The answer is `404` with "Phone answering is switched off on this server."

22. [ ] Run:

    ```bash
    curl -i -X POST http://localhost:3000/api/email/inbound
    ```

    The answer is `404` with "The inbox is switched off on this server."

   Then open http://localhost:3000/receptionist in the browser while signed in. It goes to the app, because phone answering is switched off.

## Part 5b: phone width

Make the browser window about 375 pixels wide (or use the browser's phone view), signed in as `demo@example.com`.

- [ ] The chat fills the screen, with the question box at the bottom and a "This chat" button at the top right.
- [ ] The **Show my contacts** button gives the chip; pressing it opens the card over the whole screen; the X closes it.
- [ ] The button at the top left opens the menu. Pressing Customers opens Customers and the menu closes by itself.
- [ ] The Customers list reads cleanly, one person per row, with no sideways scrolling.

## Part 6: the automated proofs

23. [ ] Stop the demo with Ctrl-C.
24. [ ] Run:

    ```bash
    pnpm test
    ```

    Every test passes. Look for these two files in the output: `wall-accounts.test.ts` (one account cannot read another) and `no-send-without-yes.test.ts` (nothing is sent without a yes).

25. [ ] Run:

    ```bash
    pnpm run licences:check
    ```

    It ends with "no GPL, AGPL, LGPL, non-commercial or unlicensed package".

26. [ ] Start the demo again with `pnpm demo`. It says the database already has its tables and the demo data is already loaded, and your added contact Priya Nair is still there after you sign in.

## Part 7 (optional): with your own model key

This part costs a little money on your own key.

27. [ ] Stop the demo. Copy `.env.example` to `.env` and put your model key after `ANTHROPIC_API_KEY=`. Leave everything else as it is.
28. [ ] Run `pnpm demo` and sign in as `demo@example.com`.
29. [ ] Ask: `Which spaces fit Wrenfield Coffee?` The answer names spaces in San Carlos between 2,500 and 3,500 square feet, from the records on file, and nothing that is not on file. Expect it to take up to two minutes.
30. [ ] Ask: `Email Dahlia Ferrante to say hello.` Cram drafts the email and holds it for your yes. Nothing is sent. No email provider is set up, so even a yes sends nothing and says so.
31. [ ] Upload a short PDF or spreadsheet with the paperclip. Cram says what kind of file it is and what it read. Check two values against the file by eye.

## When you are done

- [ ] Stop the demo with Ctrl-C.
- [ ] Delete the `data` folder if you want the next run to start from nothing.
- [ ] Delete `.env` if you made one, or keep it out of any commit. It is ignored by git.

## What this test does not cover

Docker on your own machine (a workflow proves `docker compose up` on Linux), a real Postgres of your own, sending real email or texts, the inbox, phone answering and front of house modules, and PDF making. See KNOWN_ISSUES.md.
