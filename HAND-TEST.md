# Hand test

Five cases, about 15 minutes, no keys. Do them in order in one browser window. Each case says exactly what you do and exactly what you should see. If anything differs, stop and write down the case, the step and what you saw.

**Before you start:** Node 22 and pnpm 10 (`node -v`, `pnpm -v`). In the Cram folder there is no `.env` file and no `data` folder (delete an old `data` folder).

## 1. It starts from nothing (about 4 minutes)

1. Run `pnpm install`, then `pnpm demo`.
2. **Expect** the terminal to print two demo logins, `demo@example.com` and `second@example.com`, with one password, then `the wall is ON` and `Server running on http://localhost:3000/`. The same logins are in `data/demo-login.txt`.
3. Open http://localhost:3000.
4. **Expect** a page that says "The CRM you talk to."
5. Press "Sign in to the demo". Sign in as `demo@example.com` with the printed password.
6. **Expect** the chat, with a list of screens on the left and, on the right, spaces opening soon, each with the client it suits (for example a space in Belmont for Larch Bakery).

## 2. The demo buttons read real records (about 3 minutes)

1. Press **Show my contacts** above the message box.
2. **Expect**, within a few seconds, the reply "9 contacts:", a line saying the answer came from the built-in stand-in, and a chip "9 contacts".
3. Press the chip.
4. **Expect** a card of nine contacts: six people, each with an `example.com` email and a `650-555-01xx` number, and three companies (Wrenfield Coffee, Kestrel Robotics, Larch Bakery).
5. Press **Show my buildings**, then **Show my searches**.
6. **Expect** a chip for 9 buildings (addresses in San Carlos, Redwood City and Belmont), then a chip "3 client searches".

## 3. A change is made only when asked, and is kept (about 2 minutes)

1. Type `what should I do next week?` and send it.
2. **Expect** a reply that says it is the built-in stand-in, points to the buttons, and tells you to add a model key. Nothing else changes.
3. Press **Add a sample contact**.
4. **Expect** a card for Priya Nair.
5. Press **Show my contacts**.
6. **Expect** "10 contacts", with Priya Nair and her email `priya@example.com`.

## 4. One account cannot see another (about 3 minutes)

1. Open Settings in the left list and press "Sign out".
2. Sign in as `second@example.com` with the same password.
3. Press **Show my contacts**.
4. **Expect** "1 contact": Wen Ashby. None of the first account's ten contacts.
5. Open Properties, then Clients, in the left list.
6. **Expect** both to be empty ("No buildings on file yet", "0 clients").

## 5. It works at phone width (about 3 minutes)

1. Sign out, and sign in again as `demo@example.com`.
2. Make the window about 375 pixels wide, or use the browser's phone view.
3. **Expect** the chat to fill the screen, with the message box at the bottom and the four demo buttons above it.
4. Press **Show my contacts**, then the chip.
5. **Expect** the card over the whole screen. Its X closes it.
6. Press the button at the top left, then Customers.
7. **Expect** the Customers list, one person per row, with no sideways scrolling. The menu closes by itself.

Stop the demo with Ctrl-C when you are done.

---

These steps come from [MANUAL_TEST.md](MANUAL_TEST.md), which has the long version. Cases 1, 2 and 4 were walked by a script on 2026-11-21. The first steps of case 2 were run again from a fresh clone on 2026-11-23, and the phone-width checks on 2026-11-21. The "10 contacts" count in case 3 comes from the demo data, and no one has watched it in the browser since 2026-11-21.
