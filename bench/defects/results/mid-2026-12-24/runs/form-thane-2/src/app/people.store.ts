import { action, computed, signal, type Signal } from 'thane';
import { fetchPeople, savePerson, type FieldErrors, type Profile } from '../api.js';

export const people = computed(async () => await fetchPeople());

/** the ids of the people with a save in the air */
export const inAir = signal<number[]>([]);

/** what one form on the page holds: a save answers into the form that made it, shown or not */
export type Form = {
  name: Signal<string>;
  email: Signal<string>;
  saved: Signal<Profile>;
  refused: Signal<FieldErrors>;
  status: Signal<string>;
};

export const save = action(async (form: Form) => {
  const { id } = form.saved();
  inAir([...inAir(), id]);
  form.status('saving');
  try {
    const result = await savePerson(id, form.name(), form.email());
    if (result.ok) {
      form.saved(result.person);
      form.name(result.person.name);
      form.email(result.person.email);
      form.status('saved');
      people.reload();
    } else {
      form.refused(result.errors);
      form.status('please fix the marked fields');
    }
  } catch (error) {
    form.status(`could not save: ${(error as Error).message}`);
  } finally {
    inAir(inAir().filter((other) => other !== id));
  }
});
