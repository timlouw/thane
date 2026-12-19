import { createSignal, createMemo, onSettled, For, Show } from "solid-js";
import { fetchPeople, fetchPerson, savePerson } from "./api.js";
import type { Person, Profile, FieldErrors } from "./api.d.ts";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function nameCheck(v: string): string {
  return v.trim() === "" ? "name is required" : "";
}
function emailCheck(v: string): string {
  if (v.trim() === "") return "email is required";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "" : "email is not valid";
}

export default function App() {
  // people
  const [people, setPeople] = createSignal<Person[] | null>(null);
  const [peopleError, setPeopleError] = createSignal("");
  const [refreshError, setRefreshError] = createSignal("");
  let peopleSeq = 0;

  function askPeople() {
    const seq = ++peopleSeq;
    setRefreshError("");
    if (people() === null) setPeopleError("");
    fetchPeople().then(
      list => {
        if (seq !== peopleSeq) return;
        setPeople(list);
        setPeopleError("");
      },
      e => {
        if (seq !== peopleSeq) return;
        if (people() === null) setPeopleError(msg(e));
        else setRefreshError(msg(e));
      }
    );
  }
  function retryPeople() {
    setPeople(null);
    setPeopleError("");
    askPeople();
  }
  onSettled(() => askPeople());

  // profile
  const [pickedId, setPickedId] = createSignal<number | null>(null);
  const [loadState, setLoadState] = createSignal<"loading" | "error" | "ready">("loading");
  const [loadError, setLoadError] = createSignal("");
  const [base, setBase] = createSignal<Profile | null>(null);
  const [name, setName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");
  let gen = 0;

  function loadProfile(id: number) {
    const g = ++gen;
    setLoadState("loading");
    setBase(null);
    setSaving(false);
    setStatus("");
    setServerErrors({});
    fetchPerson(id).then(
      p => {
        if (g !== gen) return;
        setBase(p);
        setName(p.name);
        setEmail(p.email);
        setLoadState("ready");
      },
      e => {
        if (g !== gen) return;
        setLoadError(msg(e));
        setLoadState("error");
      }
    );
  }
  function pick(id: number) {
    setPickedId(id);
    loadProfile(id);
  }

  const nameMsg = createMemo(() => serverErrors().name ?? nameCheck(name()));
  const emailMsg = createMemo(() => serverErrors().email ?? emailCheck(email()));
  const changed = createMemo(() => {
    const b = base();
    return !!b && (name() !== b.name || email() !== b.email);
  });
  const canSave = createMemo(() => !nameMsg() && !emailMsg() && changed() && !saving());

  function editName(v: string) {
    setName(v);
    setServerErrors(s => ({ ...s, name: undefined }));
    setStatus("");
  }
  function editEmail(v: string) {
    setEmail(v);
    setServerErrors(s => ({ ...s, email: undefined }));
    setStatus("");
  }
  function reset() {
    const b = base();
    if (!b) return;
    setName(b.name);
    setEmail(b.email);
    setServerErrors({});
    setStatus("");
  }
  function save() {
    const id = pickedId();
    if (id === null || !canSave()) return;
    const g = gen;
    setSaving(true);
    setStatus("saving");
    setServerErrors({});
    savePerson(id, name(), email()).then(
      r => {
        if (r.ok) askPeople();
        if (g !== gen) return;
        setSaving(false);
        if (r.ok) {
          setBase(r.person);
          setName(r.person.name);
          setEmail(r.person.email);
          setStatus("saved");
        } else {
          setServerErrors(r.errors);
          setStatus("please fix the marked fields");
        }
      },
      e => {
        if (g !== gen) return;
        setSaving(false);
        setStatus("could not save: " + msg(e));
      }
    );
  }

  return (
    <div>
      <section data-testid="people">
        <Show when={people()} fallback={
          <Show when={peopleError()} fallback={<p>loading people</p>}>
            <p>people error: {peopleError()}</p>
            <button data-testid="retry-people" onClick={retryPeople}>retry</button>
          </Show>
        }>
          <ul>
            <For each={people()!}>
              {p => (
                <li
                  data-testid="person"
                  aria-current={pickedId() === p.id ? "true" : undefined}
                  onClick={() => pick(p.id)}
                >
                  {p.name}
                </li>
              )}
            </For>
          </ul>
        </Show>
        <button data-testid="refresh" onClick={askPeople}>refresh</button>
        <Show when={refreshError()}>
          <p>could not refresh: {refreshError()}</p>
        </Show>
      </section>
      <section data-testid="profile">
        <Show when={pickedId() !== null} fallback={<p>pick a person</p>}>
          <Show when={loadState() === "ready"} fallback={
            <Show when={loadState() === "error"} fallback={<p>loading profile</p>}>
              <p>profile error: {loadError()}</p>
              <button data-testid="retry-profile" onClick={() => loadProfile(pickedId()!)}>retry</button>
            </Show>
          }>
            <input
              data-testid="name"
              value={name()}
              disabled={saving()}
              onInput={e => editName(e.currentTarget.value)}
            />
            <span data-testid="name-message">{nameMsg()}</span>
            <input
              data-testid="email"
              value={email()}
              disabled={saving()}
              onInput={e => editEmail(e.currentTarget.value)}
            />
            <span data-testid="email-message">{emailMsg()}</span>
            <p data-testid="changes">{changed() ? "unsaved changes" : "no unsaved changes"}</p>
            <button data-testid="save" disabled={!canSave()} onClick={save}>save</button>
            <button data-testid="reset" disabled={saving()} onClick={reset}>reset</button>
            <p data-testid="status">{status()}</p>
          </Show>
        </Show>
      </section>
    </div>
  );
}
