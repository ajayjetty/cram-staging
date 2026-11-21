export const COOKIE_NAME = "app_session_id";
export const UNAUTHED_ERR_MSG = 'Please login (10001)';
export const NOT_ADMIN_ERR_MSG = 'This login cannot do that.';

/**
 * Marks a chat message that is the owner ANSWERING one of our choice popups, rather than
 * something they composed.
 *
 * Picking "Tailor it to my dental services" from a chip used to post into the transcript
 * as though the owner had typed that sentence, the wrong speech act, and it made the
 * conversation read like they'd said things they never said. The model still needs the
 * answer in history, so it is stored normally; only the RENDERING changes. Zero-width
 * characters, so it never shows up in text the model or the owner reads.
 *
 * Lives in shared/ because both the server (which tags) and the client (which renders)
 * need the exact same string.
 */
export const CLARIFY_ANSWER_MARKER = "⁢​⁢";
