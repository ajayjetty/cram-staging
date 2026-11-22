# Upgrading

Cram has no public release yet. These steps are what `pnpm run upgrade:check` runs in CI, from the oldest release tag to the current code.

## To upgrade

1. Back up your database.

   ```bash
   pg_dump "$DATABASE_URL" > cram-before-upgrade.sql
   ```

2. Stop the server, and get the new release.

   ```bash
   git fetch --tags
   ```

   ```bash
   git checkout <the new tag>
   ```

3. Install, and see what will change.

   ```bash
   pnpm install --frozen-lockfile
   ```

   ```bash
   pnpm db:status
   ```

4. Apply the changes, then start the server.

   ```bash
   pnpm db:migrate
   ```

   The server log says `[db] migrations: database at X, code expects Y`. X and Y should match.

A migration only adds or backfills. A new one that drops a table or column, truncates, or deletes rows fails the build.

## To roll back

Each release in `CHANGELOG.md` names its rollback target. Migrations are not reversed by a command, so:

- **The release added no migration:** check out the rollback target and start it. The database is unchanged.
- **The release added migrations:** an older release ignores columns and tables it does not know, so it normally runs on the newer database. If it does not, restore the backup from step 1. Anything written since that backup is lost.

Restoring a backup has not yet been run as a timed drill.
