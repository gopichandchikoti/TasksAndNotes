import Dexie from 'dexie';
import type { ProductivityDatabase } from '../db/database';
import type { Task } from '../models/task';

/** Desktop pages can notify directly. Chrome on Android refuses that and allows it only through a service worker. */
export async function showReminder(task: Task, title: string): Promise<void> {
  const options = { body: task.title, tag: task.id, icon: `${import.meta.env.BASE_URL}icon-192.png` };
  try {
    new Notification(title, options);
  } catch (failure) {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration?.active) throw failure;
    await registration.showNotification(title, options);
  }
}

export async function deliverReminders(
  database: ProductivityDatabase,
  notify: (task: Task) => void | Promise<void>,
  now = new Date().toISOString(),
): Promise<number> {
  return database.transaction('rw', database.tasks, async () => {
    const tasks = await database.tasks.toArray();
    const due = tasks.filter(
      (task) =>
        !task.deletedAt &&
        task.status !== 'archived' &&
        task.status !== 'completed' &&
        task.reminderAt &&
        task.reminderAt <= now &&
        (!task.notifiedAt || task.notifiedAt < task.reminderAt),
    );
    for (const task of due) {
      // The transaction stays open while the platform answers, so a refusal still rolls back.
      await Dexie.waitFor(Promise.resolve(notify(task)));
      // Delivery bookkeeping does not invalidate the user's editor revision.
      await database.tasks.update(task.id, { notifiedAt: now });
    }
    return due.length;
  });
}
