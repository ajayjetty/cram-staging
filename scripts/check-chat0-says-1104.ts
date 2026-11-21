/**
 * A SEARCH SAY MADE IN THE FIRST CHAT IS SAID AS MADE THERE (1ei-a). A build check, $0, no database, no model. The first chat is chat 0,
 * and threadColumn() stores it as none, the same none a say made before 0112 or on a screen has; so a say's chat is kept and compared by
 * the chat's own number (threadScope.ts chatNumber), and a stored none stays "none kept", never read as the first chat (rule 3).
 *  1. chatNumber: 0 in the first chat, 5 in chat 5, none outside a chat and in work whose chat is not known.
 *  2. A say made in chat 0 reads "in this chat" in chat 0 and "in another chat" in chat 5; an old say kept with none reads no chat in both.
 * Shown failing first on the old compare (threadColumn, chat 0 as none).
 *   env -u DATABASE_URL npx tsx scripts/check-chat0-says-1104.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { chatNumber, threadColumn, withThread } = await import("../server/_core/threadScope");
const { chatSaid } = await import("../server/verticals/realestate/entities/searchViews");
const fails: string[] = [];
const none = new Map<number, string>();
// 1.
const inChat = async (t: number | null) => withThread(t, async () => chatNumber());
if ((await inChat(0)) !== 0) fails.push("chatNumber in the first chat is not 0");
if ((await inChat(5)) !== 5) fails.push("chatNumber in chat 5 is not 5");
if ((await inChat(null)) !== null) fails.push("chatNumber in work whose chat is not known is not none");
if (chatNumber() !== null) fails.push("chatNumber outside any chat is not none");
// 2. A say written in chat 0 keeps 0 (what searchParts writes); an old say kept none.
const madeIn0 = await inChat(0), old = null;
const read = async (t: number, v: unknown) => withThread(t, async () => chatSaid(v, chatNumber(), none));
if ((await read(0, madeIn0)) !== "in this chat") fails.push(`a say made in chat 0, read in chat 0, says ${await read(0, madeIn0)}, not "in this chat"`);
if ((await read(5, madeIn0)) !== "in another chat") fails.push(`a say made in chat 0, read in chat 5, says ${await read(5, madeIn0)}, not "in another chat"`);
if ((await read(0, old)) !== null || (await read(5, old)) !== null) fails.push("an old say kept with no chat is said as made in a chat");
// Red first: the old compare (the say written with threadColumn, read against threadColumn) never says "in this chat" in chat 0.
const oldWritten = await withThread(0, async () => threadColumn()), oldHere = await withThread(0, async () => threadColumn());
if (chatSaid(oldWritten, oldHere, none) !== null) fails.push("the red case did not show the old fault (a chat-0 say said as none kept)");
if (fails.length) { console.error(`check-chat0-says-1104: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-chat0-says-1104: pass (a say made in the first chat is \"in this chat\" there and \"in another chat\" elsewhere; a say kept with no chat stays none kept; the old compare showed none kept)");
process.exit(0);
