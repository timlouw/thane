import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { CartStore } from './cart-store';

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly cart = inject(CartStore);
  private readonly cartRegion = viewChild.required<ElementRef<HTMLElement>>('region');

  protected change(id: number, quantity: number): void {
    // The line and its buttons are about to go: keep the keyboard's place in the cart.
    if (quantity === 0) this.cartRegion().nativeElement.focus();
    void this.cart.change(id, quantity);
  }

  protected price(amount: number): string {
    return `R${amount.toFixed(2)}`;
  }
}
