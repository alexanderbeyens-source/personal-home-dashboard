/**
 * Reads the entries of a stored list. An entry that does not pass validation (a hand edit, or a
 * stricter rule in a newer version) is not shown, but it is kept as it was: every write must put
 * `unreadable` back in the file, otherwise saving something else would silently delete it.
 */
export function readEntries(list, validate) {
  const entries = [];
  const unreadable = [];
  for (const entry of list) {
    try {
      entries.push(validate(entry));
    } catch {
      unreadable.push(entry);
    }
  }
  return { entries, unreadable };
}
