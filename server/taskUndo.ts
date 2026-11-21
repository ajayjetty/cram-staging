/**
 * A TASK'S CHANGE PUT BACK BY ITS OWN DOOR (G3.5). A task is finished, reopened and merged by the task store's doors
 * (taskStore.ts), each one change line (change kind "task_facts"). Its undo goes back through the opposite door, so what
 * the door wrote beside the facts goes back with them: a task done comes off the Done tab (its line marked undone, kept),
 * a task reopened is done again with its Done line, a merged task is on the list again. A move or an update is put back
 * by its facts alone (store.ts undoEntityChange). Registered once, on import (records/horizontal.ts imports it).
 */
import { registerDomainUndo } from "./entities/store";
import { TASK } from "./entities/horizontal/task";
import { TASK_DONE_BY, type TaskDoneBy } from "./entities/horizontal/taskVocabulary";
import { completeTask, reopenTask, taskById, unmergeTask } from "./taskStore";

const label = async (businessId: number, id: number): Promise<string> => (await taskById(businessId, id))?.title ?? `task ${id}`;

registerDomainUndo(TASK.changeKind, ["complete"], async (businessId, change) => {
  const back = await reopenTask(businessId, change.recordId, change.before.status);
  if (!back) return { said: "That task is not on file any more. Nothing was changed.", undone: false };
  return { said: `Undone. **${await label(businessId, change.recordId)}** is back on your list.`, undone: true };
});

registerDomainUndo(TASK.changeKind, ["reopen"], async (businessId, change) => {
  const who: TaskDoneBy = TASK_DONE_BY.find((w) => w === change.before.completedBy) ?? "owner";
  // The trade's own work finishing again, as it was: no tick is refused on the way back.
  const done = await completeTask(businessId, change.recordId, who, { trade: true });
  if (!done) return { said: "That task is not on file any more. Nothing was changed.", undone: false };
  return { said: `Undone. **${done.task.title}** is done again.`, undone: true };
});

registerDomainUndo(TASK.changeKind, ["merge"], async (businessId, change) => {
  const status = typeof change.before.status === "string" && change.before.status !== "merged" ? change.before.status : undefined;
  const back = await unmergeTask(businessId, change.recordId, status);
  if (!back) return { said: "That task is not on file any more. Nothing was changed.", undone: false };
  return { said: `Undone. **${await label(businessId, change.recordId)}** is back on your list.`, undone: true };
});
