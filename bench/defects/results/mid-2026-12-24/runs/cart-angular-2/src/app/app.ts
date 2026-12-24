import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { CartStore } from './cart-store';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly cart = inject(CartStore);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    this.cart.refresh();
  }

  protected price(amount: number): string {
    return `R${amount.toFixed(2)}`;
  }

  protected retry(): void {
    // The button goes away, so focus moves to the heading.
    this.heading().nativeElement.focus();
    this.cart.refresh();
  }

  protected change(id: number, quantity: number): void {
    // The line and its buttons go away, so focus moves to the heading.
    if (quantity === 0) this.heading().nativeElement.focus();
    void this.cart.change(id, quantity);
  }
}
