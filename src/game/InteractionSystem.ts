import type { Interactable } from './types';

export class InteractionSystem {
  private readyAt = 0;

  consume(pressed: boolean, now: number): boolean {
    if (!pressed || now < this.readyAt) return false;
    this.readyAt = now + 300;
    return true;
  }

  nearest(items: readonly Interactable[]): Interactable | undefined {
    let focus: Interactable | undefined;
    let best = Infinity;
    for (const item of items) {
      if (item.enabled && !item.enabled()) continue;
      const distance = item.distance();
      if (distance >= 0 && distance <= item.radius && distance < best) {
        focus = item;
        best = distance;
      }
    }
    return focus;
  }
}
