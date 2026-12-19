import { createSignal, createMemo, For, Show, onSettled } from "solid-js";
import { fetchPeople, fetchPerson, savePerson } from "./api.js";
import type { Person, Profile, FieldErrors } from "./api.js";

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function checkName(v: string): string {
  return v.trim() === "" ? "name is required" : "";
}
function checkEmail(v: string): string {
  if (v.trim() === "") return "email is required";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "" : "email is not valid";
}

export default function App() {
  // people
  const [people, setPeople] = createSignal<Person[] | undefined>(undefined);
  const [peopleLoading, setPeopleLoading] = createSignal(true);
  const [peopleError, setPeopleError] = createSignal("");
  const [refreshError, setRefreshError] = createSignal("");
  let peopleReq = 0;

  const loadPeople = (initial: boolean) => {
    const req = ++peopleReq;
    setRefreshError("");
    if (initial) {
      setPeopleLoading(true);
      setPeopleError("");
    }
    fetchPeople().then(
      list => {
        if (req !== peopleReq) return;
        setPeople(list);
        setPeopleLoading(false);
        setPeopleError("");
      },
      (e: unknown) => {
        if (req !== peopleReq) return;
        if (people() === undefined) {
          setPeopleLoading(false);
          setPeopleError(msg(e));
        } else {
          setRefreshError(msg(e));
        }
      }
    );
  };

  onSettled(() => {
    loadPeople(true);
  });

  // profile
  const [selected, setSelected] = createSignal<number | undefined>(undefined);
  const [phase, setPhase] = createSignal<"none" | "loading" | "error" | "ready">("none");
  const [profileError, setProfileError] = createSignal("");
  const [base, setBase] = createSignal<Profile | undefined>(undefined);
  const [name, setName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [serverErrors, setServerErrors] = createSignal<FieldErrors>({});
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");
  let gen = 0;

  const loadProfile = (id: number) => {
    const g = ++gen;
    setSelected(id);
    setPhase("loading");
    setBase(undefined);
    setServerErrors({});
    setSaving(false);
    setStatus("");
    fetchPerson(id).then(
      p => {
        if (g !== gen) return;
        setBase(p);
        setName(p.name);
        setEmail(p.email);
        setPhase("ready");
      },
      (e: unknown) => {
        if (g !== gen) return;
        setProfileError(msg(e));
        setPhase("error");
      }
    );
  };

  const nameMsg = createMemo(() => serverErrors().name ?? checkName(name()));
  const emailMsg = createMemo(() => serverErrors().email ?? checkEmail(email()));
  const dirty = createMemo(() => {
    const b = base();
    return !!b && (name() !== b.name || email() !== b.email);
  });
  const canSave = createMemo(
    () => !nameMsg() && !emailMsg() && dirty() && !saving()
  );

  const editName = (v: string) => {
    setName(v);
    setServerErrors(s => ({ ...s, name: undefined }));
    setStatus("");
  };
  const editEmail = (v: string) => {
    setEmail(v);
    setServerErrors(s => ({ ...s, email: undefined }));
    setStatus("");
  };

  const reset = () => {
    const b = base();
    if (!b) return;
    setName(b.name);
    setEmail(b.email);
    setServerErrors({});
    setStatus("");
  };

  const save = () => {
    const id = selected();
    if (id === undefined || !canSave()) return;
    const g = gen;
    setSaving(true);
    setStatus("saving");
    savePerson(id, name(), email()).then(
      r => {
        if (r.ok) loadPeople(false);
        if (g !== gen) return;
        setSaving(false);
        if (r.ok) {
          setBase(r.person);
          setName(r.person.name);
          setEmail(r.person.email);
          setServerErrors({});
          setStatus("saved");
        } else {
          setServerErrors(r.errors);
          setStatus("please fix the marked fields");
        }
      },
      (e: unknown) => {
        if (g !== gen) return;
        setSaving(false);
        setStatus("could not save: " + msg(e));
      }
    );
  };

  return (
    <div>
      <section data-testid="people">
        <Show when={peopleLoading()}>
          <p>loading people</p>
        </Show>
        <Show when={peopleError()}>
          <p>{"people error: " + peopleError()}</p>
          <button data-testid="retry-people" onClick={() => loadPeople(true)}>
            retry
          </button>
        </Show>
        <Show when={refreshError()}>
          <p>{"could not refresh: " + refreshError()}</p>
        </Show>
        <button data-testid="refresh" onClick={() => loadPeople(false)}>
          refresh
        </button>
        <Show when={people()}>
          <ul>
            <For each={people()}>
              {p => (
                <li
                  data-testid="person"
                  aria-current={selected() === p.id ? "true" : undefined}
                  onClick={() => loadProfile(p.id)}
                >
                  {p.name}
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
      <section data-testid="profile">
        <Show when={phase() === "none"}>
          <p>pick a person</p>
        </Show>
        <Show when={phase() === "loading"}>
          <p>loading profile</p>
        </Show>
        <Show when={phase() === "error"}>
          <p>{"profile error: " + profileError()}</p>
          <button
            data-testid="retry-profile"
            onClick={() => {
              const id = selected();
              if (id !== undefined) loadProfile(id);
            }}
          >
            retry
          </button>
        </Show>
        <Show when={phase() === "ready"}>
          <div>
            <input
              data-testid="name"
              value={name()}
              disabled={saving()}
              onInput={e => editName(e.currentTarget.value)}
            />
            <span data-testid="name-message">{nameMsg()}</span>
          </div>
          <div>
            <input
              data-testid="email"
              value={email()}
              disabled={saving()}
              onInput={e => editEmail(e.currentTarget.value)}
            />
            <span data-testid="email-message">{emailMsg()}</span>
          </div>
          <p data-testid="changes">{dirty() ? "unsaved changes" : "no unsaved changes"}</p>
          <button data-testid="save" disabled={!canSave()} onClick={save}>
            save
          </button>
          <button data-testid="reset" disabled={saving()} onClick={reset}>
            reset
          </button>
          <p data-testid="status">{status()}</p>
        </Show>
      </section>
    </div>
  );
}
