import { createSignal, For, onSettled, Show } from "solid-js";
import { fetchPeople, fetchPerson, savePerson } from "./api.js";
import type { FieldErrors, Person } from "./api.js";

type Fields = { name: string; email: string };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const nameCheck = (value: string): string | null => (value.trim() === "" ? "name is required" : null);

const emailCheck = (value: string): string | null => {
  if (value.trim() === "") return "email is required";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : "email is not valid";
};

export default function App() {
  // The people list. `rows` is null until the first answer.
  const [rows, setRows] = createSignal<Person[] | null>(null);
  const [peopleError, setPeopleError] = createSignal<string | null>(null);
  const [refreshError, setRefreshError] = createSignal<string | null>(null);
  let peopleSeq = 0;

  function askPeople() {
    const seq = ++peopleSeq;
    setPeopleError(null);
    setRefreshError(null);
    fetchPeople().then(
      (people) => {
        if (seq !== peopleSeq) return;
        setRows(people);
      },
      (e: unknown) => {
        if (seq !== peopleSeq) return;
        if (rows() === null) setPeopleError(messageOf(e));
        else setRefreshError(messageOf(e));
      },
    );
  }

  // The profile. `session` counts picks and profile retries; every answer is checked against it.
  const [session, setSession] = createSignal(0);
  const [picked, setPicked] = createSignal<number | null>(null);
  const [profileState, setProfileState] = createSignal<"none" | "loading" | "error" | "ready">("none");
  const [profileError, setProfileError] = createSignal<string | null>(null);
  const [fields, setFields] = createSignal<Fields>({ name: "", email: "" });
  const [saved, setSaved] = createSignal<Fields>({ name: "", email: "" });
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [status, setStatus] = createSignal("");
  // The session of the save in the air, or null.
  const [saving, setSaving] = createSignal<number | null>(null);

  function loadProfile(id: number, s: number) {
    setProfileState("loading");
    setProfileError(null);
    fetchPerson(id).then(
      (person) => {
        if (s !== session()) return;
        setSaved({ name: person.name, email: person.email });
        setFields({ name: person.name, email: person.email });
        setServerErrors({});
        setStatus("");
        setProfileState("ready");
      },
      (e: unknown) => {
        if (s !== session()) return;
        setProfileError(messageOf(e));
        setProfileState("error");
      },
    );
  }

  function pick(id: number) {
    const s = session() + 1;
    setSession(s);
    setPicked(id);
    setStatus("");
    loadProfile(id, s);
  }

  function retryProfile() {
    const id = picked();
    if (id === null) return;
    const s = session() + 1;
    setSession(s);
    loadProfile(id, s);
  }

  const nameMessage = () => serverErrors().name ?? nameCheck(fields().name);
  const emailMessage = () => serverErrors().email ?? emailCheck(fields().email);
  const differs = () => fields().name !== saved().name || fields().email !== saved().email;
  const busy = () => saving() === session();
  const canSave = () => !nameMessage() && !emailMessage() && differs() && !busy();

  function editField(field: keyof Fields, value: string) {
    setFields({ ...fields(), [field]: value });
    setServerErrors({ ...serverErrors(), [field]: undefined });
    setStatus("");
  }

  function save() {
    const id = picked();
    if (id === null) return;
    const s = session();
    const { name, email } = fields();
    setSaving(s);
    setStatus("saving");
    savePerson(id, name, email).then(
      (result) => {
        const current = s === session();
        if (result.ok) {
          if (current) {
            if (saving() === s) setSaving(null);
            setSaved({ name: result.person.name, email: result.person.email });
            setFields({ name: result.person.name, email: result.person.email });
            setServerErrors({});
            setStatus("saved");
          }
          askPeople();
        } else if (current) {
          if (saving() === s) setSaving(null);
          setServerErrors(result.errors);
          setStatus("please fix the marked fields");
        }
      },
      (e: unknown) => {
        if (s !== session()) return;
        if (saving() === s) setSaving(null);
        setStatus(`could not save: ${messageOf(e)}`);
      },
    );
  }

  function reset() {
    const base = saved();
    setFields({ name: base.name, email: base.email });
    setServerErrors({});
    setStatus("");
  }

  const peopleStatus = () => {
    if (rows() === null) return peopleError() ? `people error: ${peopleError()}` : "loading people";
    return refreshError() ? `could not refresh: ${refreshError()}` : "";
  };

  onSettled(() => {
    askPeople();
  });

  return (
    <main>
      <section data-testid="people">
        <p>{peopleStatus()}</p>
        <Show when={rows() === null && peopleError() !== null}>
          <button data-testid="retry-people" onClick={askPeople}>
            retry
          </button>
        </Show>
        <ul>
          <For each={rows() ?? []}>
            {(person) => (
              <li>
                <button
                  data-testid="person"
                  aria-current={picked() === person.id ? "true" : undefined}
                  onClick={() => pick(person.id)}
                >
                  {person.name}
                </button>
              </li>
            )}
          </For>
        </ul>
        <button data-testid="refresh" onClick={askPeople}>
          refresh
        </button>
      </section>

      <section data-testid="profile">
        <Show when={profileState() === "none"}>
          <p>pick a person</p>
        </Show>
        <Show when={profileState() === "loading"}>
          <p>loading profile</p>
        </Show>
        <Show when={profileState() === "error"}>
          <p>{`profile error: ${profileError() ?? ""}`}</p>
          <button data-testid="retry-profile" onClick={retryProfile}>
            retry
          </button>
        </Show>
        <Show when={profileState() === "ready"}>
          <div>
            <label>
              Name
              <input
                data-testid="name"
                value={fields().name}
                disabled={busy()}
                onInput={(e) => editField("name", e.currentTarget.value)}
              />
            </label>
            <span data-testid="name-message">{nameMessage() ?? ""}</span>
            <label>
              Email
              <input
                data-testid="email"
                value={fields().email}
                disabled={busy()}
                onInput={(e) => editField("email", e.currentTarget.value)}
              />
            </label>
            <span data-testid="email-message">{emailMessage() ?? ""}</span>
            <p data-testid="changes">{differs() ? "unsaved changes" : "no unsaved changes"}</p>
            <button data-testid="save" disabled={!canSave()} onClick={save}>
              save
            </button>
            <button data-testid="reset" disabled={busy()} onClick={reset}>
              reset
            </button>
          </div>
        </Show>
        <p data-testid="status">{status()}</p>
      </section>
    </main>
  );
}
