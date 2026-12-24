import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { CartStore } from './cart-store';
import { PricePipe } from './price.pipe';

@Component({
  selector: 'app-root',
  imports: [PricePipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly cart = inject(CartStore);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  constructor() {
    void this.cart.read();
  }

  protected refresh(): void {
    void this.cart.read();
  }

  protected more(id: number): void {
    void this.cart.change(id, 1);
  }

  protected less(id: number, quantity: number): void {
    // The line and its buttons go at 0, so focus must not go with them.
    if (quantity === 1) {
      this.heading().nativeElement.focus();
    }
    void this.cart.change(id, -1);
  }
}
