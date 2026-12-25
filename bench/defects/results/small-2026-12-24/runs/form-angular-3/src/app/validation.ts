/** The client-side rule for each field: the message it shows, or null when the value is fine. */

export function nameRule(value: string): string | null {
  return value.trim() === '' ? 'name is required' : null;
}

export function emailRule(value: string): string | null {
  if (value.trim() === '') {
    return 'email is required';
  }
  return /^[^ @]+@[^ @]+\.[^ @]+$/.test(value) ? null : 'email is not valid';
}
