// Marks are sensitive academic information. Keep new unsaved drafts in the
// current browser tab; migrate old persistent drafts only after a successful
// session-storage write. Never retain result IDs, learner IDs or teacher IDs.
export function resultDraftKey(personId, examId) {
  return "vv-results-draft-" + String(personId) + "-" + String(examId);
}
const prefix = (personId) => "vv-results-draft-" + String(personId) + "-";
function read(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) ?? "null");
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
export function readPrivateDraft(
  tabStorage,
  previousStorage,
  personId,
  examId,
) {
  const key = resultDraftKey(personId, examId);
  return read(tabStorage, key) ?? read(previousStorage, key);
}
export function writePrivateDraft(
  tabStorage,
  previousStorage,
  personId,
  examId,
  rows,
) {
  const key = resultDraftKey(personId, examId);
  const minimal = rows.map((row) => ({
    SUBJECT_ID: row.SUBJECT_ID,
    SUBJECT_CODE: row.SUBJECT_CODE,
    SUBJECT_NAME: row.SUBJECT_NAME,
    SUBJECT_CATEGORY: row.SUBJECT_CATEGORY,
    PERCENTAGE: row.PERCENTAGE,
  }));
  const encoded = JSON.stringify(minimal);
  try {
    tabStorage.setItem(key, encoded);
    if (tabStorage.getItem(key) !== encoded) return false;
  } catch {
    return false;
  }
  try {
    previousStorage.removeItem(key);
  } catch {}
  return true;
}
export function clearPrivateDraft(
  tabStorage,
  previousStorage,
  personId,
  examId,
) {
  const key = resultDraftKey(personId, examId);
  for (const storage of [tabStorage, previousStorage])
    try {
      storage.removeItem(key);
    } catch {}
}
function draftKeys(storage, personId) {
  try {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix(personId))) keys.push(key);
    }
    return keys;
  } catch {
    return [];
  }
}
export function hasPrivateDrafts(tabStorage, previousStorage, personId) {
  return [tabStorage, previousStorage].some(
    (storage) => draftKeys(storage, personId).length > 0,
  );
}
export function clearPrivateDrafts(tabStorage, previousStorage, personId) {
  for (const storage of [tabStorage, previousStorage]) {
    for (const key of draftKeys(storage, personId))
      try {
        storage.removeItem(key);
      } catch {}
  }
}
