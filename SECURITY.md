# Security

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private "Report a vulnerability" button on this repository's Security tab, or email hello@openjetty.ai. Say what you found, how to reproduce it, and which version or commit you tested.

You will get an answer within 7 days. A fix or a plan follows as fast as the problem deserves. You will be credited unless you ask not to be.

## What Cram promises

- **Accounts are walled off in the database.** Row rules on every table that holds an account's rows, on by default. Only `TENANT_RLS=off` turns them off. Never run a shared install with it off.
- **Nothing is sent to a contact without a typed approval.** One door, tested.
- **A server not marked live sends email only to your own inbox** and sends no texts. `JOB_PLACE=production` marks it live.
- **Secrets live in `.env` only.** The repository holds no keys. The checks workflow runs a secret scan on every pull request.
- **Private files are private.** With local storage, a private file is served only by an address this server signed, and the address expires.

## What you must do yourself

- Set a long random `JWT_SECRET`. Set `LINK_SIGNING_SECRET` and `AD_TOKEN_ENC_KEY` too, so one secret does not do three jobs.
- Put the app behind HTTPS before anyone outside your machine uses it.
- Change or remove the demo logins before real use. Start with `pnpm run setup -- --no-demo` for a real install.
- Do not expose the database. The compose file publishes no database port; keep it that way.
- Give staff logins (role `admin`) to nobody you would not trust with every account.
- Back up your database and your file folder. Cram does not.

## Known weak points

They are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md) under "Accounts and security". The main ones: uploads are not virus scanned unless you set `FILE_SCAN_CMD`, and removing an uploaded file does not erase its bytes. To let only each account's owner approve a send, set `SEND_APPROVERS=owner`.

## Supported versions

Only the newest release gets fixes.

## Maintainer

Ajay, hello@openjetty.ai
