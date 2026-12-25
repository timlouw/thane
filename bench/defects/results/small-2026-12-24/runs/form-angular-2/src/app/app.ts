import { Component, signal, viewChild } from '@angular/core';
import { PeopleList } from './people-list';
import { ProfileForm } from './profile-form';

@Component({
  selector: 'app-root',
  imports: [PeopleList, ProfileForm],
  template: `
    <main>
      <app-people-list [selectedId]="selectedId()" (picked)="selectedId.set($event)" />
      <app-profile-form [personId]="selectedId()" (saved)="list().reload()" />
    </main>
  `,
  styles: `
    main {
      display: flex;
      gap: 2rem;
      padding: 1rem;
    }
  `,
})
export class App {
  protected readonly selectedId = signal<number | null>(null);
  protected readonly list = viewChild.required(PeopleList);
}
