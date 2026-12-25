import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { fetchPeople, fetchPerson, savePerson } from "./api.js";
import type { FieldErrors, Person, Profile } from "./api.js";

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const EMAIL = /^[^ @]+@[^ @]+\.[^ @]+$/;
const nameCheck = (v: string): string | undefined => (v.trim() === "" ? "name is required" : undefined);
const emailCheck = (v: string): string | undefined => {
  if (v.trim() === "") return "email is required";
  return EMAIL.test(v) ? undefined : "email is not valid";
};

type ProfileState = "idle" | "loading" | "error" | "ready";

export default function App() {
  // People
  const [people, setPeople] = createSignal<Person[] | null>(null);
  const [peopleErr, setPeopleErr] = createSignal<string | null>(null);
  const [refreshErr, setRefreshErr] = createSignal<string | null>(null);
  let peopleAsk = 0;

  function askPeople() {
    const ask = ++peopleAsk;
    setRefreshErr(null);
    setPeopleErr(null);
    fetchPeople().then(
      (list) => {
        if (ask === peopleAsk) setPeople(list);
      },
      (e: unknown) => {
        if (ask !== peopleAsk) return;
        if (people() === null) setPeopleErr(message(e));
        else setRefreshErr(message(e));
      },
    );
  }

  // Profile: `form` counts every load and every save's form; an answer applies only if it is still that form
  const [pickedId, setPickedId] = createSignal<number | null>(null);
  const [profileState, setProfileState] = createSignal<ProfileState>("idle");
  const [profileErr, setProfileErr] = createSignal("");
  const [saved, setSaved] = createSignal<Profile | null>(null);
  const [nameDraft, setNameDraft] = createSignal("");
  const [emailDraft, setEmailDraft] = createSignal("");
  const [serverErrs, setServerErrs] = createSignal<FieldErrors>({});
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");
  let form = 0;

  function load(id: number) {
    const token = ++form;
    setProfileState("loading");
    setProfileErr("");
    fetchPerson(id).then(
      (p) => {
        if (token !== form) return;
        setSaved(p);
        setNameDraft(p.name);
        setEmailDraft(p.email);
        setProfileState("ready");
      },
      (e: unknown) => {
        if (token !== form) return;
        setProfileErr(message(e));
        setProfileState("error");
      },
    );
  }

  function pick(id: number) {
    setPickedId(id);
    setSaved(null);
    setNameDraft("");
    setEmailDraft("");
    setServerErrs({});
    setSaving(false);
    setStatus("");
    load(id);
  }

  function retryProfile() {
    const id = pickedId();
    if (id !== null) load(id);
  }

  function editName(v: string) {
    setNameDraft(v);
    setServerErrs((s) => ({ ...s, name: undefined }));
    setStatus("");
  }

  function editEmail(v: string) {
    setEmailDraft(v);
    setServerErrs((s) => ({ ...s, email: undefined }));
    setStatus("");
  }

  function reset() {
    const s = saved();
    if (s === null) return;
    setNameDraft(s.name);
    setEmailDraft(s.email);
    setServerErrs({});
    setStatus("");
  }

  const nameMsg = createMemo(() => serverErrs().name ?? nameCheck(nameDraft()));
  const emailMsg = createMemo(() => serverErrs().email ?? emailCheck(emailDraft()));
  const dirty = createMemo(() => {
    const s = saved();
    return s !== null && (nameDraft() !== s.name || emailDraft() !== s.email);
  });
  const canSave = createMemo(
    () => saved() !== null && !saving() && dirty() && nameMsg() === undefined && emailMsg() === undefined,
  );

  function save() {
    if (!canSave()) return;
    const id = pickedId();
    if (id === null) return;
    const token = form;
    setSaving(true);
    setStatus("saving");
    savePerson(id, nameDraft(), emailDraft()).then(
      (res) => {
        if (res.ok) {
          if (token === form) {
            setSaved(res.person);
            setNameDraft(res.person.name);
            setEmailDraft(res.person.email);
            setServerErrs({});
            setSaving(false);
            setStatus("saved");
          }
          askPeople();
          return;
        }
        if (token !== form) return;
        setServerErrs({ name: res.errors.name, email: res.errors.email });
        setSaving(false);
        setStatus("please fix the marked fields");
      },
      (e: unknown) => {
        if (token !== form) return;
        setSaving(false);
        setStatus(`could not save: ${message(e)}`);
      },
    );
  }

  onSettled(() => {
    askPeople();
  });

  return (
    <main>
      <section data-testid="people">
        <button type="button" data-testid="refresh" onClick={() => askPeople()}>
          Refresh
        </button>
        <Show
          when={people() !== null}
          fallback={
            <Show
              when={peopleErr() === null}
              fallback={
                <>
                  <p>{`people error: ${peopleErr() ?? ""}`}</p>
                  <button type="button" data-testid="retry-people" onClick={() => askPeople()}>
                    Retry
                  </button>
                </>
              }
            >
              <p>loading people</p>
            </Show>
          }
        >
          <ul>
            <For each={people() ?? []}>
              {(p) => (
                <li>
                  <button
                    type="button"
                    data-testid="person"
                    aria-current={pickedId() === p.id ? "true" : undefined}
                    onClick={() => pick(p.id)}
                  >
                    {p.name}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={refreshErr() !== null}>
          <p>{`could not refresh: ${refreshErr() ?? ""}`}</p>
        </Show>
      </section>

      <section data-testid="profile">
        <Show when={pickedId() !== null} fallback={<p>pick a person</p>}>
          <Show when={profileState() === "loading"}>
            <p>loading profile</p>
          </Show>
          <Show when={profileState() === "error"}>
            <p>{`profile error: ${profileErr()}`}</p>
            <button type="button" data-testid="retry-profile" onClick={() => retryProfile()}>
              Retry
            </button>
          </Show>
          <Show when={profileState() === "ready"}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <label>
                Name
                <input
                  data-testid="name"
                  value={nameDraft()}
                  disabled={saving()}
                  onInput={(e) => editName(e.currentTarget.value)}
                />
              </label>
              <p data-testid="name-message">{nameMsg() ?? ""}</p>
              <label>
                Email
                <input
                  data-testid="email"
                  value={emailDraft()}
                  disabled={saving()}
                  onInput={(e) => editEmail(e.currentTarget.value)}
                />
              </label>
              <p data-testid="email-message">{emailMsg() ?? ""}</p>
              <button type="submit" data-testid="save" disabled={!canSave()}>
                Save
              </button>
              <button type="button" data-testid="reset" disabled={saving()} onClick={() => reset()}>
                Reset
              </button>
            </form>
          </Show>
        </Show>
        <p data-testid="changes">{dirty() ? "unsaved changes" : "no unsaved changes"}</p>
        <p data-testid="status">{status()}</p>
      </section>
    </main>
  );
}
