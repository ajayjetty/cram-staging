# Worked example: inbox

**What it does.** Messages from your website chat, your email and your text line land in one list. Cram drafts a reply from your knowledge base and records. The draft waits for your yes. Nothing is sent before it.

**Status in this release.** Switched off. The code is in the repo, and nobody has proven it end to end recently, so it does not run unless you switch it on. What is proven is the rule it must obey: no reply leaves without a yes. This example shows that proof, then how to switch the module on to try it yourself.

## The proof you can run now

```bash
pnpm test
```

Look for `no-send-without-yes.test.ts`. It shows that:

- a reply to an email that arrived, with no approval from you, is refused by the send door and reaches no mail provider;
- a text back to a missed call, with no approval, is refused the same way;
- the same message with a real approval does go to the provider (a stand-in, in the test);
- no file other than the send door can hand a message to the mail or text provider at all.

And `local-files.test.ts` shows that while the module is off, its public addresses (`/api/email/inbound`, `/api/twilio/sms/inbound`, `/api/sam/...`) answer "not found".

## Switching it on to try it

1. In `.env` set:

   ```
   CRAM_MODULES=file-reading,form-filling,real-estate,inbox
   ```

2. Add your own email provider key and inbound address (see the email settings in `.env.example`), and your model key.
3. Restart. "Customer chats" appears in the left list.
4. Send an email to your inbound address from another mailbox. It appears in the list with a draft reply.
5. Read the draft. Press send, or change it first. Only then does it go.

A server that is not marked live (`JOB_PLACE=production`) sends email only to your own `SUPPORT_EMAIL`, with the real recipient named in the subject. Leave it that way while you test.

## What to check by eye

- A question your knowledge base cannot answer gets a draft that says so and passes the question to you. It does not invent an answer.
- An automatic message (an out-of-office reply, a newsletter) gets no draft.
- Someone who asked not to be contacted is left out, whoever picked the list.

## Limits today

- Not proven end to end. Treat it as code to read and test, not as a finished feature.
- Texting is off by default even with the module on (`CUSTOMER_TEXT_LIVE`).
- Proving each channel is planned for May 2027 (ROADMAP.md).

## Where the code is

`server/emailInbox.ts`, `server/samChat.ts`, `server/customerChats.ts`, `server/customerText.ts`, and the send door in `server/sendDoor.ts`.
