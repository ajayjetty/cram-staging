/**
 * Which person's request this is (New feature 83).
 *
 * An account can have several people. Every signed-in request runs inside this scope (set in
 * _core/trpc.ts), so whatever it writes can say who did it: the message typed, the chat
 * opened, the record changed, the send said yes to, the line in the done list. Work the crew
 * does on its own (a schedule, a background job) runs outside it: no person.
 *
 * Its own file with no imports, for the same reason as threadScope.ts: the database helpers
 * need it.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Login = {
  userId: number;
  /** The account holder (businesses.userId): their chats from before people were added are theirs. */
  holder: boolean;
};

const scope = new AsyncLocalStorage<Login>();

export function withLogin<T>(login: Login | null | undefined, fn: () => Promise<T>): Promise<T> {
  return login ? scope.run(login, fn) : fn();
}

export function currentLogin(): Login | undefined {
  return scope.getStore();
}

/** The value stored in a "who did it" column: the person, or null for the crew. */
export function loginColumn(): number | null {
  return scope.getStore()?.userId ?? null;
}
