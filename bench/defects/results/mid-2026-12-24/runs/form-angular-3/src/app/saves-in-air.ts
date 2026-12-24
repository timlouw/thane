import { Service, signal } from '@angular/core';

/** Which people's profiles have a save in the air, whether or not their form is still shown. */
@Service()
export class SavesInAir {
  private readonly ids = signal<ReadonlySet<number>>(new Set());

  has(id: number): boolean {
    return this.ids().has(id);
  }

  add(id: number): void {
    this.ids.update((ids) => new Set(ids).add(id));
  }

  delete(id: number): void {
    this.ids.update((ids) => new Set([...ids].filter((other) => other !== id)));
  }
}
