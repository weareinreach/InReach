# Data Correctness Spec — Edit/Create Operations

## Core behavior

1. **Editable fields save and display correctly.** If a user can see and change a field, then change it and save, the new value must be persisted and reflected in the UI — without requiring a page refresh to see it, and still correct on a later reload.

2. **Non-editable fields are actually non-editable.** If a field shouldn't be changed by the user, the UI must prevent the change from being made in the first place (disabled/read-only), not just hide a save button after the fact.

3. **Field requirements are enforced.** Any validation rule on a field (required, format, length, uniqueness, cross-field dependency) must be enforced before the value is accepted — not silently dropped or silently accepted anyway.

4. **Displayed data is accurate.** Anywhere a field's value is shown — not just the edit form — it must match the actual stored value, not a stale, cached, or default value.

## Failure and edge-case behavior

5. **Failures are visible and don't silently drop data.** If a save fails partway — the core record succeeds but something dependent fails (e.g. a translation sync call, a related record write) — define whether that's all-or-nothing or partial, and either way the user must get a real error, not a silent no-op or an unrelated crash.

6. **Canceling discards.** If a user edits a field and backs out without saving, nothing from that edit should persist anywhere.

7. **Enforcement exists on the server, not just the UI.** Any rule the UI enforces (locked field, validation, permission) must also be enforced by the API. A UI restriction alone is not correctness — it has to hold even if the UI is bypassed.

8. **No duplication from repeated submission.** Clicking save twice, or a client retry after a slow response, must not create duplicate records or run a side effect twice.

9. **Every view of a field agrees.** The same field is often shown in more than one place (edit screen, list view, public-facing page, search results). After a save, all of them must reflect the new value — not just the one screen being tested.

10. **Concurrent edits have a defined outcome.** If two sessions edit the same record, the expected result (last write wins, conflict warning, etc.) should be explicit rather than left to incidental code behavior.

11. **Blank vs. never-set is a deliberate choice, not an accident.** Clarify, per field, whether clearing it to empty is the same state as it never having been filled in, and make sure the code reflects that choice consistently.

12. **Translated fields are accurate in every locale**, not just the one being tested in. A field can look correct in the default language and be stale or wrong in every other language it syncs to.

13. **Stale responses don't win.** If two saves or two fetches for the same field are in flight at once, an older response arriving late must not overwrite a newer value already shown.

## How to use this

For any edit/create feature being tested or reviewed, each numbered item above is a pass/fail check against the feature's actual behavior — not against what the code currently does. Where a check fails, that's a defect regardless of whether the code is internally consistent with itself.
