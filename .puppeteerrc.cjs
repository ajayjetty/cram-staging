/**
 * Where puppeteer keeps its Chromium.
 *
 * ⚠️ NOT the default ~/.cache/puppeteer, and no longer inside node_modules either.
 *
 * Railway builds in one container and runs in another, so a browser downloaded to the
 * build user's home directory never reaches the running image. That much was already
 * known. What was NOT known is that node_modules does not reliably survive either:
 * production logged "Chromium NOT FOUND at /app/node_modules/.puppeteer_cache/..." on a
 * deploy whose config was, on paper, entirely correct, the install script was approved in
 * pnpm-workspace.yaml and the shared libraries were listed in railpack.json. The runtime
 * image resolves its own node_modules, and a directory in there that is not a package, and
 * whose name begins with a dot, does not come through it.
 *
 * So: a plain directory at the app root, beside dist/. It travels the way build output
 * travels, it is not hidden, and nothing prunes it. The build script installs the browser
 * into it EXPLICITLY rather than trusting a postinstall hook to have fired in a container
 * nobody can see. PUPPETEER_EXECUTABLE_PATH still overrides everything.
 *
 * Every PDF link on the live site returned 503 while this was wrong, silently, because the
 * renderer fails soft by design.
 *
 * CommonJS on purpose: package.json is "type": "module", and a .cjs file is read the same
 * way whatever that says.
 *
 * Changing this needs the browser re-installed once:
 *   pnpm exec puppeteer browsers install chrome
 */
const { join } = require("path");

/** @type {import("puppeteer").Configuration} */
module.exports = {
  cacheDirectory: join(__dirname, "browsers"),
};
