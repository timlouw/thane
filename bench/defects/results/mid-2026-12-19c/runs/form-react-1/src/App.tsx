import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPeople, fetchPerson, savePerson } from "./api.js";
import type { FieldErrors, Person, Profile } from "./api.js";

type PeopleState = {
  loading: boolean;
  list: Person[] | null;
  error: string | null;
  refreshError: string | null;
};

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function validateName(v: string): string {
  return v.trim() === "" ? "name is required" : "";
}
function validateEmail(v: string): string {
  if (v.trim() === "") return "email is required";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "" : "email is not valid";
}

type SaveStatus =
  | { kind: "none" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "refused" }
  | { kind: "failed"; message: string };

function statusText(s: SaveStatus): string {
  switch (s.kind) {
    case "saving":
      return "saving";
    case "saved":
      return "saved";
    case "refused":
      return "please fix the marked fields";
    case "failed":
      return "could not save: " + s.message;
    default:
      return "";
  }
}

function ProfileForm({
  id,
  initial,
  onSaved,
}: {
  id: number;
  initial: Profile;
  onSaved: () => void;
}) {
  const [base, setBase] = useState({ name: initial.name, email: initial.email });
  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ kind: "none" });
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const nameMsg = serverErrors.name ?? validateName(name);
  const emailMsg = serverErrors.email ?? validateEmail(email);
  const dirty = name !== base.name || email !== base.email;
  const canSave = !nameMsg && !emailMsg && dirty && !saving;

  const save = () => {
    if (!canSave) return;
    setSaving(true);
    setStatus({ kind: "saving" });
    savePerson(id, name, email).then(
      (res) => {
        if (res.ok) onSaved();
        if (!mounted.current) return;
        setSaving(false);
        if (res.ok) {
          setBase({ name: res.person.name, email: res.person.email });
          setName(res.person.name);
          setEmail(res.person.email);
          setServerErrors({});
          setStatus({ kind: "saved" });
        } else {
          setServerErrors(res.errors);
          setStatus({ kind: "refused" });
        }
      },
      (e: unknown) => {
        if (!mounted.current) return;
        setSaving(false);
        setStatus({ kind: "failed", message: msg(e) });
      },
    );
  };

  return (
    <div>
      <div>
        <input
          data-testid="name"
          value={name}
          disabled={saving}
          onChange={(e) => {
            setName(e.target.value);
            setServerErrors((s) => ({ ...s, name: undefined }));
            setStatus({ kind: "none" });
          }}
        />
        <span data-testid="name-message">{nameMsg}</span>
      </div>
      <div>
        <input
          data-testid="email"
          value={email}
          disabled={saving}
          onChange={(e) => {
            setEmail(e.target.value);
            setServerErrors((s) => ({ ...s, email: undefined }));
            setStatus({ kind: "none" });
          }}
        />
        <span data-testid="email-message">{emailMsg}</span>
      </div>
      <div data-testid="changes">{dirty ? "unsaved changes" : "no unsaved changes"}</div>
      <button data-testid="save" disabled={!canSave} onClick={save}>
        Save
      </button>
      <button
        data-testid="reset"
        disabled={saving}
        onClick={() => {
          setName(base.name);
          setEmail(base.email);
          setServerErrors({});
          setStatus({ kind: "none" });
        }}
      >
        Reset
      </button>
      <div data-testid="status">{statusText(status)}</div>
    </div>
  );
}

type ProfileState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; profile: Profile };

function ProfileView({ id, onSaved }: { id: number; onSaved: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ProfileState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetchPerson(id).then(
      (profile) => {
        if (!cancelled) setState({ kind: "ready", profile });
      },
      (e: unknown) => {
        if (!cancelled) setState({ kind: "error", message: msg(e) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  if (state.kind === "loading") return <div>loading profile</div>;
  if (state.kind === "error") {
    return (
      <div>
        <div>{"profile error: " + state.message}</div>
        <button
          data-testid="retry-profile"
          onClick={() => {
            setState({ kind: "loading" });
            setAttempt((a) => a + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }
  return <ProfileForm id={id} initial={state.profile} onSaved={onSaved} />;
}

export default function App() {
  const [people, setPeople] = useState<PeopleState>({
    loading: true,
    list: null,
    error: null,
    refreshError: null,
  });
  const [picked, setPicked] = useState<number | null>(null);
  const seq = useRef(0);

  const request = useCallback(() => {
    const mine = ++seq.current;
    fetchPeople().then(
      (list) => {
        if (mine !== seq.current) return;
        setPeople({ loading: false, list, error: null, refreshError: null });
      },
      (e: unknown) => {
        if (mine !== seq.current) return;
        setPeople((p) =>
          p.list
            ? { ...p, loading: false, refreshError: msg(e) }
            : { loading: false, list: null, error: msg(e), refreshError: null },
        );
      },
    );
  }, []);

  const load = useCallback(
    (initial: boolean) => {
      setPeople((p) =>
        initial
          ? { loading: true, list: null, error: null, refreshError: null }
          : { ...p, refreshError: null },
      );
      request();
    },
    [request],
  );

  useEffect(() => {
    request();
  }, [request]);

  const refresh = useCallback(() => load(false), [load]);

  return (
    <div>
      <section data-testid="people">
        {people.list === null && people.loading && <div>loading people</div>}
        {people.error !== null && (
          <div>
            <div>{"people error: " + people.error}</div>
            <button data-testid="retry-people" onClick={() => load(true)}>
              Retry
            </button>
          </div>
        )}
        {people.refreshError !== null && <div>{"could not refresh: " + people.refreshError}</div>}
        <button data-testid="refresh" onClick={refresh}>
          Refresh
        </button>
        {people.list?.map((p) => (
          <div
            key={p.id}
            data-testid="person"
            role="button"
            tabIndex={0}
            aria-current={picked === p.id ? "true" : undefined}
            onClick={() => setPicked(p.id)}
          >
            {p.name}
          </div>
        ))}
      </section>
      <section data-testid="profile">
        {picked === null ? (
          <div>pick a person</div>
        ) : (
          <ProfileView key={picked} id={picked} onSaved={refresh} />
        )}
      </section>
    </div>
  );
}
