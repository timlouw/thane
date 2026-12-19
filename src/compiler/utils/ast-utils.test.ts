import { describe, expect, test } from 'bun:test';
import { expressionIsNeverNullish, replaceReferences } from './ast-utils.js';

describe('replaceReferences', () => {
  test('preserves explicit object property keys while renaming values', () => {
    expect(replaceReferences('{ product: product, nested: product.id }', 'product', 'item')).toBe(
      '{ product: item, nested: item.id }',
    );
  });

  test('expands shorthand properties to preserve original key name', () => {
    expect(replaceReferences('{ product, count: product.count }', 'product', 'item')).toBe(
      '{ product: item, count: item.count }',
    );
  });

  test('supports expression replacements (not only identifiers)', () => {
    expect(replaceReferences('{ product }', 'product', 'product$()')).toBe('{ product: product$() }');
    expect(replaceReferences('select(product)', 'product', 'product$()')).toBe('select(product$())');
  });

  test('does not rename property-access names', () => {
    expect(replaceReferences('obj.product + product', 'product', 'item')).toBe('obj.product + item');
  });

  test('keeps the text of everything else: a tagged template stays html`…`', () => {
    expect(replaceReferences('show(row, html`<b>${row.name}</b>`)', 'row', 'item')).toBe(
      'show(item, html`<b>${item.name}</b>`)',
    );
    expect(replaceReferences("row.a  +  'row' // row", 'row', 'item')).toBe("item.a  +  'row' // row");
  });

  test('a function that declares the name shadows it', () => {
    expect(replaceReferences('rows.map((row) => row.id).concat(row)', 'row', 'item')).toBe(
      'rows.map((row) => row.id).concat(item)',
    );
    expect(replaceReferences('rows.find(({ row }) => row).x + row', 'row', 'item')).toBe(
      'rows.find(({ row }) => row).x + item',
    );
  });

  test('with `read`, a call of the name without arguments is replaced whole, and every other reference as before', () => {
    const rewrite = (expr: string): string => replaceReferences(expr, 'row', 'row$()', 'row$v()');
    expect(rewrite('row().name + pick(row)')).toBe('row$v().name + pick(row$())');
    expect(rewrite('row({ ...row(), on: false })')).toBe('row$()({ ...row$v(), on: false })');
    expect(rewrite('{ row, name: row().name }')).toBe('{ row: row$(), name: row$v().name }');
    expect(rewrite('html`<b>${row().name}</b>`')).toBe('html`<b>${row$v().name}</b>`');
    // Not a read of the name: a method of it, a method named like it, an optional call
    expect(rewrite('row.peek() + list.row() + row?.()')).toBe('row$().peek() + list.row() + row$()?.()');
    expect(rewrite('rows.map((row) => row()).concat(row())')).toBe('rows.map((row) => row()).concat(row$v())');
  });
});

describe('expressionIsNeverNullish', () => {
  test('text, a template, a number, a sum, and a conditional or a fallback that ends in one', () => {
    for (const expression of [
      "'on'",
      '`a ${b()}`',
      '`plain`',
      '3',
      "active() ? 'on' : ''",
      "(a() ? 'x' : b() ? 'y' : `z${c()}`)",
      "'btn ' + kind()",
      "kind() ?? ''",
      "kind() || 'none'",
      "row.look ?? (wide() ? 'wide' : 'narrow')",
    ]) {
      expect([expression, expressionIsNeverNullish(expression)]).toEqual([expression, true]);
    }
  });

  test('a read, a call, and a conditional or a fallback that can end in nothing', () => {
    for (const expression of [
      'kind()',
      'row.look',
      "active() ? 'on' : undefined",
      "active() ? 'on' : null",
      "active() && 'on'",
      'a() ?? b()',
      'a() || b()',
      'undefined',
      'String(kind())',
      'not an expression (',
    ]) {
      expect([expression, expressionIsNeverNullish(expression)]).toEqual([expression, false]);
    }
  });
});
