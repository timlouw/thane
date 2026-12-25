/** The text of a failure, whatever was thrown */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `<a>@<b>.<c>`, each part one or more characters, none a space or an `@` */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The client's message for a name, or '' when it is fine */
export function nameError(name: string): string {
  return name.trim() === '' ? 'name is required' : '';
}

/** The client's message for an email, or '' when it is fine */
export function emailError(email: string): string {
  if (email.trim() === '') return 'email is required';
  return EMAIL.test(email) ? '' : 'email is not valid';
}
