import { action, batch, computed, linked, signal } from 'thane';
import { fetchPeople, fetchPerson, savePerson } from '../api.js';

export const people = computed(async () => fetchPeople());

export const pickedId = signal<number | null>(null);
const epoch = signal(0);
export const profile = computed(async () => {
  epoch();
  const id = pickedId();
  return id === null ? undefined : await fetchPerson(id);
});

export const base = linked(() => profile());
export const name = linked(() => profile()?.name ?? '');
export const email = linked(() => profile()?.email ?? '');
export const serverName = linked(() => (profile() ? '' : ''));
export const serverEmail = linked(() => (profile() ? '' : ''));
export const status = linked(() => (profile() ? '' : ''));
export const saving = signal(false);

export const pick = (id: number) =>
  batch(() => {
    saving(false);
    status('');
    serverName('');
    serverEmail('');
    pickedId(id);
    epoch(epoch() + 1);
  });

export const nameMessage = computed(() => serverName() || (name().trim() === '' ? 'name is required' : ''));
export const emailMessage = computed(() => {
  if (serverEmail()) return serverEmail();
  const v = email();
  if (v.trim() === '') return 'email is required';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'email is not valid';
});
export const dirty = computed(() => name() !== (base()?.name ?? '') || email() !== (base()?.email ?? ''));
export const canSave = computed(() => nameMessage() === '' && emailMessage() === '' && dirty() && !saving());

export const editName = (v: string) =>
  batch(() => {
    name(v);
    serverName('');
    status('');
  });
export const editEmail = (v: string) =>
  batch(() => {
    email(v);
    serverEmail('');
    status('');
  });
export const reset = () =>
  batch(() => {
    name(base()?.name ?? '');
    email(base()?.email ?? '');
    serverName('');
    serverEmail('');
    status('');
  });

export const save = action(async () => {
  const id = pickedId();
  if (id === null || !canSave()) return;
  const mark = epoch();
  batch(() => {
    saving(true);
    status('saving');
  });
  try {
    const r = await savePerson(id, name(), email());
    if (r.ok) people.reload();
    if (mark !== epoch()) return;
    if (r.ok) {
      batch(() => {
        base(r.person);
        name(r.person.name);
        email(r.person.email);
        serverName('');
        serverEmail('');
        saving(false);
        status('saved');
      });
    } else {
      batch(() => {
        serverName(r.errors.name ?? '');
        serverEmail(r.errors.email ?? '');
        saving(false);
        status('please fix the marked fields');
      });
    }
  } catch (e) {
    if (mark !== epoch()) return;
    batch(() => {
      saving(false);
      status(`could not save: ${e instanceof Error ? e.message : String(e)}`);
    });
  }
});
