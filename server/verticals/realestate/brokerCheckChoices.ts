/**
 * THE OWNER'S TWO PICKS FOR CHECKING WITH LISTING BROKERS (New feature 64). Each is one word
 * here; both ways of each are built and tested, so his answer is a one-line change and not a
 * rebuild. The same for every account: nothing here is per business.
 *
 * 1. HOW A MESSAGE TO A LISTING BROKER GOES.
 *    "from_the_app_on_his_yes": held; on his yes it goes from the account's own number (as a
 *      message to a leasing prospect does). Most numbers on an export are office lines that do
 *      not take texts, and a broker's reply comes back to the account's number, not his phone.
 *    "his_own_phone": the app writes each text and sends nothing, ever. He sends each from his
 *      own phone, and the reply comes to him. (An EMAIL to a broker, which only arises for a
 *      broker with no number who is a contact on file with an address, is still held for his
 *      yes: it goes from his own business address and the reply comes to him.)
 *    THE DESK'S DECISION, 10-01: "his_own_phone". The owner was asked twice and did not pick;
 *    this is the way that sends nothing new. Improvement 63 holds the two open questions.
 *
 * 2. WHEN A BROKER'S ANSWER SHOWS ON A CLIENT PAGE THAT IS ALREADY PUBLISHED.
 *    "at_once": as a newer export already changes a page.
 *    "on_his_yes": it is kept on the listing at once, and goes on a published page only when he
 *      says to show it. (A page he has not published yet, or one made afterwards, carries it
 *      either way: he reads those before any client does.)
 *    THE DESK'S DECISION, 10-01: "at_once".
 */
export type BrokerTexts = "from_the_app_on_his_yes" | "his_own_phone";
export type AnswerOnPage = "at_once" | "on_his_yes";
// (Written as a cast so the compiler keeps both ways in view: every branch on these stays checked.)
export const BROKER_TEXTS = "his_own_phone" as BrokerTexts;
export const ANSWER_ON_A_PUBLISHED_PAGE = "at_once" as AnswerOnPage;

// What the tool text says to Claude follows the picks, so it never describes the way not taken.
export const CHECK_HOW = BROKER_TEXTS === "his_own_phone" ? "WRITTEN FOR HIM TO SEND from his own phone (the app sends no text)" : "HELD for his yes";
export const CHECK_AFTER = BROKER_TEXTS === "his_own_phone"
  ? `No text is sent, ever: the reply shows each message for him to send himself. Only an email to a broker (one with no number who is a contact with an address) is held, and "send it" is approve_send.`
  : `Nothing is sent: the reply shows each message, held together; "send them" is approve_send.`;
