# S-flush-1: `onFlush`: a write that keeps out of another update's hold

The programs that ReactiveScript's scenario [S-flush-1](https://github.com/solidjs/reactivescript/blob/bbe2a189aff1a36589d45a4d5b49c00e25757e6a/scenarios/S-flush-1.md) refuses, written in Thane. A program's number is its place among the scenario's rejected variants.

## 1. IO_IN_REACTIVE: no equivalent

`onFlush` is called in an equation. Thane has no `onFlush`: no write is held, so there is nothing to keep a write out of.

## 2. HOOK_CALLBACK: no equivalent

`onFlush` is given a value and no function. Thane has no `onFlush`: no write is held, so there is nothing to keep a write out of.
