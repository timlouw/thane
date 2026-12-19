# Profile form

Build a page that edits people's profiles: a list of people, and a form with the profile of the person picked, whose fields are checked as they are typed and which is saved on the server.

## The API (`src/api.js`, given; do not change it)

- `fetchPeople(): Promise<{ id: number; name: string }[]>`. May reject with an `Error`.
- `fetchPerson(id: number): Promise<{ id: number; name: string; email: string }>`: one person's profile. May reject with an `Error`.
- `savePerson(id: number, name: string, email: string): Promise<{ ok: true; person: { id: number; name: string; email: string } } | { ok: false; errors: { name?: string; email?: string } }>`: saves a profile.
  - `ok: true`: the server took it. `person` is the profile as the server now holds it, which may differ from what was sent (the server tidies what it is given).
  - `ok: false`: the server refused it. `errors` has a message for each field it refused: `{ email: "email is taken" }`.
  - It rejects with an `Error` when the save did not happen.

Answers take an unknown time and can arrive in any order.

## What the page must do

Elements the tests look for carry these `data-testid`s. Text in quotes must appear exactly as written.

1. **People**, `people`.
   - Ask `fetchPeople()` when the page loads. Until its first answer arrives: `loading people`.
   - If that fails: `people error: <message>`, and a button `retry-people` that asks again (`loading people` until the answer).
   - Then one row per person, `data-testid="person"`, reading the person's name. Clicking a row picks that person. The row of the person picked has the attribute `aria-current="true"`; no other row has it.
   - A button `refresh` asks `fetchPeople()` again. The rows stay as they are until the answer arrives, then show it. If it fails, the rows stay as they are and the section shows `could not refresh: <message>` until the next time the list is asked for.
   - After each save the server takes, the list is asked for again in the same way, so that it shows the new name.
   - Reading the list never changes the form: what is typed in it stays as it is.
2. **Profile**, `profile`.
   - No one picked: `pick a person`.
   - Picking a person asks `fetchPerson(id)`. Until it answers: `loading profile`, with no fields on the page and nothing of a person picked before.
   - If it fails: `profile error: <message>`, and a button `retry-profile` that asks `fetchPerson(id)` again (`loading profile` until the answer).
   - When it answers, the form shows that profile. Only the profile of the person picked last may ever show, whatever order the answers arrive in.
   - Picking another person drops what was typed for the one before. A save made before another person was picked changes nothing in the form or the status, neither while it is in the air nor when it answers (the list is still asked for again if the server took it).
3. **Fields.** Two text inputs, `name` and `email`, each with an element for its message: `name-message` and `email-message`. A field with no message leaves its element empty (or has none).
   - Each field is checked as it is typed. `name`: `name is required` when it is empty or only spaces. `email`: `email is required` when it is empty or only spaces; otherwise `email is not valid` unless it reads `<a>@<b>.<c>`, where `<a>`, `<b>` and `<c>` are each one or more characters, none of them a space or an `@` (`ann@example.com` is valid; `ann@example`, `ann@` and `ann @example.com` are not).
   - A message from the server (in the `errors` of a refused save) shows at its field, in place of the field's own, until that field is edited. Editing one field does not clear the other field's message.
4. **Unsaved changes**, `changes`: `unsaved changes` when either field differs from the profile as last loaded or saved, otherwise `no unsaved changes`. A field typed back to what it was is no change.
5. **Save**, a button `save`. It is enabled only when no field shows a message, a field differs from the profile as last loaded or saved, and no save of this profile is in the air. A click calls `savePerson(id, name, email)` with the fields as they are, untrimmed. While that save is in the air, the two fields and `reset` are disabled.
   - The server took it: the fields hold `person` as the server answered it, and that is now the profile as last saved.
   - The server refused it: the fields keep what was typed, and each of the server's messages shows at its field.
   - It failed: the fields keep what was typed, and Save is enabled again.
6. **Reset**, a button `reset`: puts both fields back to the profile as last loaded or saved, and clears every message, the server's included.
7. **Status**, `status`.
   - `saving` while a save of the form shown is in the air.
   - After it answers: `saved` when the server took it, `please fix the marked fields` when the server refused it, and `could not save: <message>` when it failed.
   - That stays until a field is edited, the form is reset, another save starts or another person is picked. Otherwise the status is empty.
