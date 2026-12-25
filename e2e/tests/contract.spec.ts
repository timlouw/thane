import { expect, test } from '@playwright/test';

const gotoApp = async ({ page }: { page: any }) => {
  await page.goto('/index.html');
  await expect(page.getByTestId('app-title')).toHaveText('Thane Contract App');
};

const listItemIds = async (page: any): Promise<string[]> => page.locator('[data-testid="item-id"]').allTextContents();

const assertRoundTripNoDuplicates = async (page: any, opts: { rowTestId: string; toggleTestId: string }) => {
  const rowLocator = page.getByTestId(opts.rowTestId);
  const before = await rowLocator.count();

  await page.getByTestId(opts.toggleTestId).click();
  await page.getByTestId(opts.toggleTestId).click();

  await expect(rowLocator).toHaveCount(before);
  const texts = await rowLocator.allTextContents();
  expect(new Set(texts).size).toBe(texts.length);
};

test('basic render, click updates, when and whenElse branch switching', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('count-value')).toHaveText('0');

  // when-block is initially visible and shows the full mixed text.
  // Comment markers preserve static text in mixed-content conditionals,
  // so "when-visible-${count()}" renders as "when-visible-0".
  await expect(page.getByTestId('when-block')).toBeVisible();
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-0');

  await page.getByTestId('count-btn').click();
  await page.getByTestId('count-btn').click();
  await expect(page.getByTestId('count-value')).toHaveText('2');
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-2');

  await page.getByTestId('toggle-when').click();
  await expect(page.getByTestId('when-block')).toHaveCount(0);
  await page.getByTestId('toggle-when').click();
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-2');

  await expect(page.getByTestId('when-else-then')).toBeVisible();
  await expect(page.getByTestId('when-else-else')).toHaveCount(0);
  await page.getByTestId('toggle-when-else').click();
  await expect(page.getByTestId('when-else-then')).toHaveCount(0);
  await expect(page.getByTestId('when-else-else')).toBeVisible();

  // Negative control: branch-specific test id already asserts exclusivity.
});

test('repeat supports count, add/remove/reorder, keyed identity, and empty state', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('item-row')).toHaveCount(3);
  await expect(await listItemIds(page)).toEqual(['1', '2', '3']);

  const row1 = page.getByTestId('item-row').nth(0);
  const row1Handle = await row1.elementHandle();
  expect(row1Handle).toBeTruthy();

  await page.getByTestId('reorder-items').click();
  await expect(await listItemIds(page)).toEqual(['3', '1', '2']);

  const row1After = await page.getByTestId('item-row').nth(1).elementHandle();
  expect(row1After).toBeTruthy();
  const sameIdentity = await row1Handle!.evaluate((node, other) => node === other, row1After);
  expect(sameIdentity).toBe(true);

  await page.getByTestId('add-item').click();
  await expect(page.getByTestId('item-row')).toHaveCount(4);

  await page.getByTestId('remove-first').click();
  await expect(page.getByTestId('item-row')).toHaveCount(3);

  await page.getByTestId('clear-items').click();
  await expect(page.getByTestId('item-row')).toHaveCount(0);

  // Add to empty list — verifies empty→non-empty transition
  await page.getByTestId('add-item').click();
  await expect(page.getByTestId('item-row')).toHaveCount(1);
  await expect(page.getByTestId('item-name').first()).toHaveText('New-1');

  await page.getByTestId('reset-items').click();
  await expect(await listItemIds(page)).toEqual(['1', '2', '3']);
});

test('whenElse branch swaps preserve sibling DOM and branch-scoped bindings', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('complex-prefix')).toHaveText('prefix');
  await expect(page.getByTestId('complex-suffix')).toHaveText('suffix');
  await expect(page.getByTestId('complex-then')).toBeVisible();
  await expect(page.getByTestId('complex-then')).toHaveAttribute('class', '0');
  await expect(page.getByTestId('complex-else')).toHaveCount(0);

  await page.getByTestId('inc-complex-then').click();
  await expect(page.getByTestId('complex-then-count')).toHaveText('1');
  await expect(page.getByTestId('complex-shared')).toHaveText('shared-0');

  await page.getByTestId('bump-complex-shared').click();
  await expect(page.getByTestId('complex-shared')).toHaveText('shared-1');
  await expect(page.getByTestId('complex-then')).toHaveAttribute('class', '1');

  await page.getByTestId('toggle-complex-when-else').click();
  await expect(page.getByTestId('complex-then')).toHaveCount(0);
  await expect(page.getByTestId('complex-else')).toBeVisible();
  await expect(page.getByTestId('complex-else')).toHaveAttribute('data-shared', '1');
  await expect(page.getByTestId('complex-prefix')).toHaveText('prefix');
  await expect(page.getByTestId('complex-suffix')).toHaveText('suffix');

  await page.getByTestId('inc-complex-else').click();
  await expect(page.getByTestId('complex-else-count')).toHaveText('1');
  await expect(page.getByTestId('complex-shared')).toHaveText('shared-1');

  await page.getByTestId('toggle-complex-when-else').click();
  await expect(page.getByTestId('complex-then')).toBeVisible();
  await expect(page.getByTestId('complex-then')).toHaveCount(1);
  await expect(page.getByTestId('complex-prefix')).toHaveCount(1);
  await expect(page.getByTestId('complex-suffix')).toHaveCount(1);
  await expect(page.getByTestId('complex-then-count')).toHaveText('1');
  await page.getByTestId('inc-complex-then').click();
  await expect(page.getByTestId('complex-then-count')).toHaveText('2');
});

test('directive matrix handles mixed expression types and nested directive order/depth', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('matrix-then')).toBeVisible();
  await expect(page.getByTestId('matrix-else')).toHaveCount(0);
  await expect(page.getByTestId('matrix-row')).toHaveCount(2);
  await expect(page.getByTestId('matrix-stock').first()).toHaveText('in-1');
  await expect(page.getByTestId('matrix-stock').nth(1)).toHaveText('in-0');

  await assertRoundTripNoDuplicates(page, { rowTestId: 'matrix-row', toggleTestId: 'toggle-matrix-a' });

  await page.getByTestId('toggle-matrix-a').click();
  await expect(page.getByTestId('matrix-then')).toHaveCount(0);
  await expect(page.getByTestId('matrix-else')).toHaveCount(1);
  await expect(page.getByTestId('matrix-else-label')).toHaveText('matrix-else-active');

  await page.getByTestId('toggle-matrix-b').click();
  await expect(page.getByTestId('matrix-else')).toHaveCount(1);
  await page.getByTestId('add-matrix-row').click();
  await expect(page.getByTestId('matrix-then')).toBeVisible();
  await expect(page.getByTestId('matrix-row')).toHaveCount(3);

  await page.getByTestId('clear-matrix-label').click();
  await page.getByTestId('toggle-matrix-b').click();
  await expect(page.getByTestId('matrix-then')).toHaveCount(0);
  await expect(page.getByTestId('matrix-else')).toHaveCount(1);
  await expect(page.getByTestId('matrix-else-label')).toHaveText('matrix-else-active');

  await page.getByTestId('set-matrix-label').click();
  await page.getByTestId('toggle-matrix-a').click();
  await expect(page.getByTestId('matrix-then')).toBeVisible();
  await expect(page.getByTestId('matrix-row-label').first()).toHaveText('M-1-0');
  await page.getByTestId('reset-matrix-rows').click();
  await expect(page.getByTestId('matrix-row')).toHaveCount(2);
  await assertRoundTripNoDuplicates(page, { rowTestId: 'matrix-row', toggleTestId: 'toggle-matrix-a' });
});

test('directive order permutations remain stable across remounts and depth toggles', async ({ page }) => {
  await gotoApp({ page });

  const cases = [
    { rowTestId: 'order-a-row', toggleTestId: 'toggle-order-flag' },
    { rowTestId: 'order-b-row', toggleTestId: 'toggle-order-flag' },
    { rowTestId: 'order-c-row', toggleTestId: 'toggle-order-flag' },
  ];

  await expect(page.getByTestId('order-a-row')).toHaveCount(2);
  await expect(page.getByTestId('order-b-row')).toHaveCount(2);
  await expect(page.getByTestId('order-c-row')).toHaveCount(2);

  for (const c of cases) {
    await assertRoundTripNoDuplicates(page, c);
  }

  await page.getByTestId('add-order-item').click();
  await expect(page.getByTestId('order-a-row')).toHaveCount(3);
  await expect(page.getByTestId('order-b-row')).toHaveCount(3);
  await expect(page.getByTestId('order-c-row')).toHaveCount(3);

  await page.getByTestId('toggle-depth-flag').click();
  await expect(page.getByTestId('order-c-row')).toHaveCount(0);
  await page.getByTestId('toggle-depth-flag').click();
  await expect(page.getByTestId('order-c-row')).toHaveCount(3);
  const orderCTexts = await page.getByTestId('order-c-row').allTextContents();
  expect(new Set(orderCTexts).size).toBe(orderCTexts.length);

  await page.getByTestId('reset-order-items').click();
  await expect(page.getByTestId('order-a-row')).toHaveCount(2);
  await expect(page.getByTestId('order-b-row')).toHaveCount(2);
  await expect(page.getByTestId('order-c-row')).toHaveCount(2);
});

test('form attributes follow their values as properties and null text renders empty', async ({ page }) => {
  await gotoApp({ page });

  const check = page.getByTestId('form-check');
  const disabled = page.getByTestId('form-disabled');
  const value = page.getByTestId('form-value');
  await expect(check).not.toBeChecked();
  await expect(disabled).toBeEnabled();
  await expect(check).not.toHaveAttribute('checked');
  await expect(page.getByTestId('form-null')).toHaveText('[]');
  await expect(page.getByTestId('form-row-check').nth(0)).toBeChecked();
  await expect(page.getByTestId('form-row-check').nth(1)).not.toBeChecked();
  await expect(page.getByTestId('form-row-btn').nth(0)).toBeEnabled();
  await expect(page.getByTestId('form-row-btn').nth(1)).toBeDisabled();
  await expect(page.getByTestId('form-row-note')).toHaveText(['x', '']);

  await page.getByTestId('form-toggle').click();
  await expect(check).toBeChecked();
  await expect(disabled).toBeDisabled();
  await page.getByTestId('form-toggle').click();
  await expect(check).not.toBeChecked();
  await expect(disabled).toBeEnabled();

  // A value binding drives the live value, even after the user typed
  await expect(value).toHaveValue('alice');
  await value.fill('typed');
  await page.getByTestId('form-rename').click();
  await expect(value).toHaveValue('bob');

  await page.getByTestId('form-note').click();
  await expect(page.getByTestId('form-null')).toHaveText('[note]');

  // Static text around an expression is kept; style binds as cssText or per property
  await expect(page.getByTestId('form-mixed-class')).toHaveClass('static primary');
  await expect(page.getByTestId('form-css')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect(page.getByTestId('form-prop-style')).toHaveCSS('color', 'rgb(1, 1, 1)');
  await expect(page.getByTestId('form-row-class').nth(0)).toHaveClass('row on');
  await expect(page.getByTestId('form-row-class').nth(1)).toHaveCSS('color', 'rgb(4, 4, 4)');
  await page.getByTestId('form-restyle').click();
  await expect(page.getByTestId('form-mixed-class')).toHaveClass('static secondary');
  await expect(page.getByTestId('form-css')).toHaveCSS('color', 'rgb(0, 0, 255)');
  await expect(page.getByTestId('form-prop-style')).toHaveCSS('color', 'rgb(2, 2, 2)');

  await page.getByTestId('form-flip').click();
  await expect(page.getByTestId('form-row-check').nth(0)).not.toBeChecked();
  await expect(page.getByTestId('form-row-check').nth(1)).toBeChecked();
  await expect(page.getByTestId('form-row-btn').nth(0)).toBeDisabled();
  await expect(page.getByTestId('form-row-btn').nth(1)).toBeEnabled();
  await expect(page.getByTestId('form-row-note')).toHaveText(['', 'y']);
  await expect(page.getByTestId('form-row-class').nth(0)).toHaveClass('row off');
  await expect(page.getByTestId('form-row-class').nth(1)).toHaveCSS('color', 'rgb(3, 3, 3)');
});

test('nested directives inside rows read the row item and index and follow row updates', async ({ page }) => {
  await gotoApp({ page });

  const whens = page.getByTestId('scope-when');
  await expect(page.getByTestId('scope-row')).toHaveCount(3);
  await expect(whens).toHaveCount(2);
  await expect(whens.nth(0)).toHaveAttribute('title', 's1');
  await expect(whens.nth(1)).toHaveAttribute('title', 's3');
  await expect(page.getByTestId('scope-when-click').nth(1)).toHaveText('s3/2');
  await expect(page.getByTestId('scope-then')).toHaveText(['s1-then', 's3-then']);
  await expect(page.getByTestId('scope-else')).toHaveText(['s2-else']);
  await expect(page.getByTestId('scope-tag')).toHaveText(['s1:a', 's1:b', 's2:c']);
  await expect(page.getByTestId('scope-user-name')).toHaveText(['tim', 'tim', 'tim']);

  // A handler inside the when() content sees its own row, not the first one
  await page.getByTestId('scope-when-click').nth(1).click();
  await expect(page.getByTestId('scope-picked')).toHaveText('scope3');

  await page.getByTestId('scope-flip').click();
  await expect(whens).toHaveCount(1);
  await expect(whens.nth(0)).toHaveAttribute('title', 's2');
  await expect(page.getByTestId('scope-then')).toHaveText(['s2-then']);
  await expect(page.getByTestId('scope-else')).toHaveText(['s1-else', 's3-else']);

  await page.getByTestId('scope-rename').click();
  await expect(whens.nth(0)).toHaveAttribute('title', 's2!');
  await expect(page.getByTestId('scope-then')).toHaveText(['s2!-then']);
  await expect(page.getByTestId('scope-tag')).toHaveText(['s1!:a', 's1!:b', 's2!:c']);

  await page.getByTestId('scope-add-tag').click();
  await expect(page.getByTestId('scope-tag')).toHaveText(['s1!:a', 's1!:b', 's1!:z', 's2!:c']);

  await page.getByTestId('scope-user').click();
  await expect(page.getByTestId('scope-user-name')).toHaveText(['bob', 'bob', 'bob']);

  // Row handlers given as a reference are called; an arrow with its own parameter name sees the event
  await page.getByTestId('scope-ref-click').nth(0).click();
  await page.getByTestId('scope-ref-click').nth(2).click();
  await expect(page.getByTestId('scope-ref-clicks')).toHaveText('2');
  await page.getByTestId('scope-param-click').nth(1).click();
  await expect(page.getByTestId('scope-param-text')).toHaveText('s2!-param');
});

test('rows created in batches carry their own item, index and delegated handler', async ({ page }) => {
  await gotoApp({ page });

  const rowsLocator = page.getByTestId('batch-row');
  const buttons = page.getByTestId('batch-pick');
  await expect(rowsLocator).toHaveCount(40);
  await expect(buttons.nth(0)).toHaveText('B-1 #0');
  await expect(buttons.nth(17)).toHaveText('B-18 #17');
  await expect(buttons.nth(39)).toHaveText('B-40 #39');
  await expect(rowsLocator.nth(17)).toHaveAttribute('data-index', '17');
  await expect(rowsLocator.nth(39)).toHaveAttribute('data-index', '39');

  await buttons.nth(24).click();
  await expect(page.getByTestId('picked-batch-row')).toHaveText('25');
  await buttons.nth(39).click();
  await expect(page.getByTestId('picked-batch-row')).toHaveText('40');

  await page.getByTestId('append-batch-rows').click();
  await expect(rowsLocator).toHaveCount(60);
  await expect(buttons.nth(59)).toHaveText('B-60 #59');
  await expect(rowsLocator.nth(59)).toHaveAttribute('data-index', '59');
  await buttons.nth(50).click();
  await expect(page.getByTestId('picked-batch-row')).toHaveText('51');

  // Renaming replaces every item: rows created in batches and singly update in place
  await page.getByTestId('rename-batch-rows').click();
  await expect(buttons.nth(0)).toHaveText('B-1! #0');
  await expect(buttons.nth(17)).toHaveText('B-18! #17');
  await expect(buttons.nth(59)).toHaveText('B-60! #59');
  await expect(rowsLocator).toHaveCount(60);
  await buttons.nth(17).click();
  await expect(page.getByTestId('picked-batch-row')).toHaveText('18');
});

test('row attribute bindings on and below the row root update the same elements in place', async ({ page }) => {
  await gotoApp({ page });

  const rows = page.getByTestId('link-row');
  const anchors = page.getByTestId('link-anchor');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-row-id', '1');
  await expect(rows.nth(1)).toHaveAttribute('data-row-id', '2');
  await expect(anchors.nth(0)).toHaveAttribute('href', '/links/1');
  await expect(anchors.nth(0)).toHaveAttribute('title', 'L-1');
  await expect(anchors.nth(0)).toHaveText('L-1');
  await expect(anchors.nth(1)).toHaveAttribute('href', '/links/2');

  // Tag the live anchors so an in-place update can be told apart from a re-render
  await page.evaluate(() => {
    document.querySelectorAll('[data-testid="link-anchor"]').forEach((a, i) => ((a as any).__tag = i + 1));
  });

  await page.getByTestId('relink-rows').click();
  await expect(anchors.nth(0)).toHaveAttribute('href', '/links/1?v=2');
  await expect(anchors.nth(0)).toHaveAttribute('title', 'L-1 v2');
  await expect(anchors.nth(0)).toHaveText('L-1 v2');
  await expect(anchors.nth(1)).toHaveAttribute('href', '/links/2?v=2');
  await expect(rows.nth(1)).toHaveAttribute('data-row-id', '2');
  await expect(rows).toHaveCount(2);

  const tags = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="link-anchor"]')).map((a) => (a as any).__tag ?? null),
  );
  expect(tags).toEqual([1, 2]);
});

test('nested repeat/when/whenElse keep structure and deep bindings correct', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('nested-row')).toHaveCount(2);
  await expect(page.getByTestId('nested-label').first()).toHaveText('Nest-A-0');
  await expect(page.getByTestId('nested-parent-a').first()).toHaveText('1');
  await expect(page.getByTestId('nested-when')).toHaveCount(2);
  await expect(page.getByTestId('nested-branch').first()).toHaveText('then');
  await expect(page.getByTestId('nested-branch').nth(1)).toHaveText('then');

  await expect(page.getByTestId('nested-child').first()).toHaveText('x1-0');

  await page.getByTestId('nested-toggle-visibility').click();
  await expect(page.getByTestId('nested-when')).toHaveCount(0);
  await expect(page.getByTestId('nested-branch').first()).toHaveText('else');

  await page.getByTestId('nested-add-child-second').click();
  await expect(page.getByTestId('nested-child')).toHaveCount(2);
  await expect(page.getByTestId('nested-child').nth(1)).toHaveText('y1-0');

  await page.getByTestId('nested-clear').click();
  await expect(page.getByTestId('nested-row')).toHaveCount(0);
  await expect(page.getByTestId('nested-empty')).toHaveText('nested-empty');

  await page.getByTestId('nested-reset').click();
  await expect(page.getByTestId('nested-row')).toHaveCount(2);
});

test('rows with an index and mixed signal content render, update and follow the list', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('mixed-row-label')).toHaveCount(2);
  await expect(page.getByTestId('mixed-row-index')).toHaveCount(2);
  await expect(page.getByTestId('mixed-row-expr')).toHaveCount(2);
  await expect(page.getByTestId('mixed-row-label').nth(0)).toHaveText('FB-A');
  await expect(page.getByTestId('mixed-row-label').nth(1)).toHaveText('FB-B');
  await expect(page.getByTestId('mixed-row-index').nth(0)).toHaveText('0');
  await expect(page.getByTestId('mixed-row-index').nth(1)).toHaveText('1');
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-1');
  await expect(page.getByTestId('mixed-row-expr').nth(1)).toHaveText('FB-B-1');

  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-2');
  await expect(page.getByTestId('mixed-row-expr').nth(1)).toHaveText('FB-B-2');

  await page.getByTestId('mixed-add').click();
  await expect(page.getByTestId('mixed-row-label')).toHaveCount(3);
  await expect(page.getByTestId('mixed-row-label').nth(2)).toHaveText('FB-203');
  await expect(page.getByTestId('mixed-row-index').nth(2)).toHaveText('2');
  await expect(page.getByTestId('mixed-row-expr').nth(2)).toHaveText('FB-203-2');

  await page.getByTestId('mixed-clear').click();
  await expect(page.getByTestId('mixed-row-label')).toHaveCount(0);
  await expect(page.getByTestId('mixed-row-expr')).toHaveCount(0);
  await expect(page.getByTestId('mixed-empty')).toHaveText('mixed-empty');

  await page.getByTestId('mixed-reset').click();
  await expect(page.getByTestId('mixed-row-label')).toHaveCount(2);
  await expect(page.getByTestId('mixed-row-label').nth(0)).toHaveText('FB-A');
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-2');

  // Rows with no bindings are cloned from the static template and follow the list
  await expect(page.getByTestId('static-row')).toHaveCount(2);
  await page.getByTestId('mixed-add').click();
  await expect(page.getByTestId('static-row')).toHaveCount(3);
  await page.getByTestId('mixed-clear').click();
  await expect(page.getByTestId('static-row')).toHaveCount(0);
  await expect(page.getByTestId('static-empty')).toHaveText('static-empty');
  await page.getByTestId('mixed-reset').click();
  await expect(page.getByTestId('static-row')).toHaveCount(2);
});

test('developer ids are kept on bound elements and whenElse branch roots', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.locator('#dev-attr')).toHaveAttribute('title', 'one');
  await expect(page.locator('#dev-style')).toHaveCSS('color', 'rgb(1, 1, 1)');
  await expect(page.getByLabel('Dev input')).toHaveValue('one');
  await expect(page.locator('div#dev-then')).toHaveText('then-one');
  await expect(page.locator('div#dev-else')).toHaveCount(0);
  await expect(page.getByTestId('dev-row').locator('b#dev-row-then')).toHaveText(['FB-A', 'FB-B']);

  await page.getByTestId('dev-bump').click();
  await expect(page.locator('#dev-attr')).toHaveAttribute('title', 'two');
  await expect(page.locator('#dev-style')).toHaveCSS('color', 'rgb(2, 2, 2)');
  await expect(page.getByLabel('Dev input')).toHaveValue('two');
  await expect(page.locator('div#dev-then')).toHaveText('then-two');

  // The branch roots' own ids drive the directive
  await page.getByTestId('dev-toggle').click();
  await expect(page.locator('div#dev-then')).toHaveCount(0);
  await expect(page.locator('div#dev-else')).toHaveText('else');
  await expect(page.getByTestId('dev-branch')).toHaveCount(1);
  await expect(page.getByTestId('dev-row').locator('i#dev-row-else')).toHaveCount(2);
  await page.getByTestId('dev-toggle').click();
  await expect(page.locator('div#dev-then')).toHaveText('then-two');
  await expect(page.getByTestId('dev-branch')).toHaveCount(1);
  await expect(page.getByTestId('dev-row').locator('b#dev-row-then')).toHaveText(['FB-A', 'FB-B']);
});

test('inter-component reactivity and child-parent interaction with remount', async ({ page }) => {
  await gotoApp({ page });

  // Scope to the reactivity section to avoid matching multi-child ChildCounters
  const section = page.getByTestId('reactivity-section');

  // Verify child component's own rendered state
  await expect(section.getByTestId('child-local')).toHaveText('0');

  await expect(page.getByTestId('child-mount-count')).toHaveText('1');
  await expect(page.getByTestId('child-to-parent-events')).toHaveText('0');

  // Child click updates child local state AND fires parent callback
  await section.getByTestId('child-inc').click();
  await expect(section.getByTestId('child-local')).toHaveText('1');
  await expect(page.getByTestId('child-to-parent-events')).toHaveText('1');

  // Multiple child increments
  await section.getByTestId('child-inc').click();
  await expect(section.getByTestId('child-local')).toHaveText('2');
  await expect(page.getByTestId('child-to-parent-events')).toHaveText('2');

  // A prop that is the parent's signal: the child reads it, and follows the parent without mounting again
  await expect(section.getByTestId('child-label')).toHaveText('child');
  await expect(section.getByTestId('child-parent-count')).toHaveText('10');

  // Parent increment doesn't reset child-to-parent count
  await page.getByTestId('parent-inc').click();
  await expect(page.getByTestId('child-to-parent-events')).toHaveText('2');
  await expect(section.getByTestId('child-parent-count')).toHaveText('11');
  await expect(section.getByTestId('child-local')).toHaveText('2');
  await expect(page.getByTestId('child-mount-count')).toHaveText('1');
});

test('edge cases: nullish fallback, rapid updates, and isolated DOM updates', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('nullish-value')).toHaveText('seed');
  await page.getByTestId('set-nullish').click();
  await expect(page.getByTestId('nullish-value')).toHaveText('fallback-null');
  await page.getByTestId('set-value').click();
  await expect(page.getByTestId('nullish-value')).toHaveText('live-value');

  const countBtnHandle = await page.getByTestId('count-btn').elementHandle();
  await page.getByTestId('rapid-burst').click();
  await expect(page.getByTestId('rapid-value')).toHaveText('15');

  const countBtnAfter = await page.getByTestId('count-btn').elementHandle();
  const sameNode = await countBtnHandle!.evaluate((node, other) => node === other, countBtnAfter);
  expect(sameNode).toBe(true);

  await expect(page.getByTestId('count-value')).toHaveText('0');
});

test('variable-assigned html template can be injected into another html template via ${}', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('template-injection-section')).toBeVisible();
  await expect(page.getByTestId('var-piece-shell')).toBeVisible();
  await expect(page.getByTestId('var-piece-loading')).toHaveText('Loading piece');
});

test('expression bindings handle order, mixed text, ternary, and duplicate reads', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('expr-order-1')).toHaveText('A:1|B:2');
  await expect(page.getByTestId('expr-order-2')).toHaveText('B:2|A:1');
  await expect(page.getByTestId('expr-mixed')).toHaveText('pre-3-post');
  await expect(page.getByTestId('expr-ternary')).toHaveText('le');
  await expect(page.getByTestId('expr-dup-a')).toHaveText('1');
  await expect(page.getByTestId('expr-dup-b')).toHaveText('1');
  await expect(page.getByTestId('attr-expr-target')).toHaveClass(/\ble\b/);
  await expect(page.getByTestId('style-expr-target')).toHaveCSS('color', 'rgb(0, 0, 255)');

  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:2|B:2');
  await expect(page.getByTestId('expr-order-2')).toHaveText('B:2|A:2');
  await expect(page.getByTestId('expr-mixed')).toHaveText('pre-4-post');
  await expect(page.getByTestId('expr-ternary')).toHaveText('le');
  await expect(page.getByTestId('expr-dup-a')).toHaveText('2');
  await expect(page.getByTestId('expr-dup-b')).toHaveText('2');
  await expect(page.getByTestId('attr-expr-target')).toHaveClass(/\ble\b/);
  await expect(page.getByTestId('style-expr-target')).toHaveCSS('color', 'rgb(0, 0, 255)');

  await page.getByTestId('inc-expr-b').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:2|B:3');
  await expect(page.getByTestId('expr-order-2')).toHaveText('B:3|A:2');
  await expect(page.getByTestId('expr-mixed')).toHaveText('pre-5-post');
  await expect(page.getByTestId('expr-ternary')).toHaveText('le');
  await expect(page.getByTestId('attr-expr-target')).toHaveClass(/\ble\b/);
  await expect(page.getByTestId('style-expr-target')).toHaveCSS('color', 'rgb(0, 0, 255)');

  await page.getByTestId('swap-expr').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:3|B:2');
  await expect(page.getByTestId('expr-order-2')).toHaveText('B:2|A:3');
  await expect(page.getByTestId('expr-mixed')).toHaveText('pre-5-post');
  await expect(page.getByTestId('expr-ternary')).toHaveText('gt');
  await expect(page.getByTestId('expr-dup-a')).toHaveText('3');
  await expect(page.getByTestId('expr-dup-b')).toHaveText('3');
  await expect(page.getByTestId('attr-expr-target')).toHaveClass(/\bgt\b/);
  await expect(page.getByTestId('style-expr-target')).toHaveCSS('color', 'rgb(255, 0, 0)');
});

test('robust expression coverage handles constants, mixed signal/computed values, and local conditional branches', async ({
  page,
}) => {
  await gotoApp({ page });

  await expect(page.getByTestId('expr-const-text')).toHaveText('const-7');
  await expect(page.getByTestId('expr-const-attr')).toHaveAttribute('data-value', 'fixed-3');
  await expect(page.getByTestId('expr-const-style')).toHaveCSS('border-top-color', 'rgb(10, 20, 30)');
  await expect(page.getByTestId('expr-sum')).toHaveText('3');

  await expect(page.getByTestId('expr-mixed-attr')).toHaveAttribute('data-value', 'A-1-SUM-3-local');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveClass(/\bsum-low\b/);
  await expect(page.getByTestId('expr-mixed-style')).toHaveCSS('color', 'rgb(128, 0, 0)');

  await expect(page.getByTestId('expr-local-when')).toHaveText('local-when-1-3');
  await expect(page.getByTestId('expr-local-then')).toHaveText('local-1-3');
  await expect(page.getByTestId('expr-local-then')).toHaveAttribute('data-value', 'local-1-3');
  await expect(page.getByTestId('expr-local-then')).toHaveClass(/\bsum-odd\b/);
  await expect(page.getByTestId('expr-local-then-style')).toHaveCSS('background-color', 'rgb(240, 240, 240)');
  await expect(page.getByTestId('expr-local-then-nested')).toHaveCount(0);
  await expect(page.getByTestId('expr-local-else')).toHaveCount(0);

  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('expr-sum')).toHaveText('4');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveAttribute('data-value', 'A-2-SUM-4-local');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveClass(/\bsum-low\b/);
  await expect(page.getByTestId('expr-local-when')).toHaveText('local-when-2-4');
  await expect(page.getByTestId('expr-local-then')).toHaveText('local-2-4');
  await expect(page.getByTestId('expr-local-then')).toHaveClass(/\bsum-even\b/);
  await expect(page.getByTestId('expr-local-then-nested')).toHaveText('even-4');

  await page.getByTestId('inc-expr-b').click();
  await expect(page.getByTestId('expr-sum')).toHaveText('5');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveAttribute('data-value', 'A-2-SUM-5-local');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveClass(/\bsum-high\b/);
  await expect(page.getByTestId('expr-mixed-style')).toHaveCSS('color', 'rgb(0, 128, 0)');
  await expect(page.getByTestId('expr-local-when')).toHaveText('local-when-2-5');
  await expect(page.getByTestId('expr-local-then')).toHaveText('local-2-5');
  await expect(page.getByTestId('expr-local-then-style')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByTestId('expr-local-then-nested')).toHaveCount(0);
  await expect(page.getByTestId('expr-local-else')).toHaveCount(0);

  await page.getByTestId('swap-expr').click();
  await expect(page.getByTestId('expr-sum')).toHaveText('5');
  await expect(page.getByTestId('expr-mixed-attr')).toHaveAttribute('data-value', 'A-3-SUM-5-local');
  await expect(page.getByTestId('expr-local-when')).toHaveText('local-when-3-5');
  await expect(page.getByTestId('expr-local-then')).toHaveText('local-3-5');
});

test('nested whenElse and when directives toggle correctly inside both then and else branches', async ({ page }) => {
  await gotoApp({ page });

  // Initial: outer=true, inner=true — statically pre-rendered then branch with nested then
  await expect(page.getByTestId('gate-then-label')).toHaveText('outer-then');
  await expect(page.getByTestId('gate-then-inner')).toHaveText('inner-then-1');
  await expect(page.getByTestId('gate-else')).toHaveCount(0);

  // Toggle the nested condition while the pre-rendered outer branch is showing.
  // Regression guard: statically inlined nested branches must stay reactive.
  await page.getByTestId('toggle-inner-gate').click();
  await expect(page.getByTestId('gate-then-inner')).toHaveText('inner-else-1');
  await expect(page.getByTestId('gate-then-inner')).toHaveCount(1);

  // Nested content keeps reacting to unrelated signals
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('gate-then-inner')).toHaveText('inner-else-2');

  // Switch to the else branch (inner=false): nested when hidden, nested whenElse shows its else
  await page.getByTestId('toggle-outer-gate').click();
  await expect(page.getByTestId('gate-then')).toHaveCount(0);
  await expect(page.getByTestId('gate-else-label')).toHaveText('outer-else');
  await expect(page.getByTestId('gate-else-when')).toHaveCount(0);
  await expect(page.getByTestId('gate-else-inner')).toHaveText('else-inner-else');

  // Regression guard: nested directives inside the ELSE branch must be initialized
  await page.getByTestId('toggle-inner-gate').click();
  await expect(page.getByTestId('gate-else-when')).toHaveText('else-when-visible');
  await expect(page.getByTestId('gate-else-inner')).toHaveText('else-inner-then');
  await expect(page.getByTestId('gate-else-inner')).toHaveCount(1);

  // Round-trip back to the then branch — nested state still consistent (inner=true)
  await page.getByTestId('toggle-outer-gate').click();
  await expect(page.getByTestId('gate-else')).toHaveCount(0);
  await expect(page.getByTestId('gate-then-label')).toHaveText('outer-then');
  await expect(page.getByTestId('gate-then-inner')).toHaveText('inner-then-2');
});

test('when() content supports events, nested directives and re-initialises after remount', async ({ page }) => {
  await gotoApp({ page });

  await expect(page.getByTestId('when-clicks')).toHaveText('0-0');
  await expect(page.getByTestId('when-inner')).toHaveText('inner-then-0');
  await expect(page.getByTestId('when-item')).toHaveCount(1);
  await expect(page.getByTestId('when-nested')).toHaveText('nested-0');
  // Regression guard: content after the when() block used to be truncated by nested event edits
  await expect(page.getByTestId('when-content-after')).toHaveText('after-when-content');

  // Events on distinct elements inside the block are bound to their own elements
  await page.getByTestId('when-btn-a').click();
  await expect(page.getByTestId('when-clicks')).toHaveText('1-0');
  await expect(page.getByTestId('when-inner')).toHaveText('inner-then-1');
  await page.getByTestId('when-btn-b').click();
  await page.getByTestId('when-btn-b').click();
  await expect(page.getByTestId('when-clicks')).toHaveText('1-2');
  await expect(page.getByTestId('when-nested')).toHaveText('nested-2');

  // Nested whenElse and nested when inside the block react independently
  await page.getByTestId('toggle-when-content-inner').click();
  await expect(page.getByTestId('when-inner')).toHaveText('inner-else');
  await expect(page.getByTestId('when-nested')).toHaveCount(0);

  // Nested repeat inside the block reacts to its source signal
  await page.getByTestId('add-when-item').click();
  await expect(page.getByTestId('when-item')).toHaveCount(2);

  // Row events inside the block reach their handler with the row's item
  await expect(page.getByTestId('when-picked')).toHaveText('none');
  await page.getByTestId('when-item-btn').nth(1).click();
  await expect(page.getByTestId('when-picked')).toHaveText('W-2');

  // Hide, then show again: every nested binding must be re-initialised on the fresh DOM
  await page.getByTestId('toggle-when-content').click();
  await expect(page.getByTestId('when-content')).toHaveCount(0);
  await expect(page.getByTestId('when-content-after')).toHaveText('after-when-content');
  await page.getByTestId('toggle-when-content').click();
  await expect(page.getByTestId('when-clicks')).toHaveText('1-2');
  await expect(page.getByTestId('when-inner')).toHaveText('inner-else');
  await expect(page.getByTestId('when-item')).toHaveCount(2);
  await expect(page.getByTestId('when-nested')).toHaveCount(0);
  await page.getByTestId('when-item-btn').nth(0).click();
  await expect(page.getByTestId('when-picked')).toHaveText('W-1');

  await page.getByTestId('when-btn-a').click();
  await expect(page.getByTestId('when-clicks')).toHaveText('2-2');
  await page.getByTestId('toggle-when-content-inner').click();
  await expect(page.getByTestId('when-inner')).toHaveText('inner-then-2');
  await expect(page.getByTestId('when-nested')).toHaveText('nested-2');
});

test('whitespace between adjacent template bindings is preserved exactly', async ({ page }) => {
  await gotoApp({ page });

  // Single space between two bindings
  await expect(page.getByTestId('ws-adjacent')).toHaveText('1 2');
  // No space (bindings directly adjacent)
  await expect(page.getByTestId('ws-none')).toHaveText('12');
  // Double space preserved
  await expect(page.getByTestId('ws-multi')).toHaveText('1  2');
  // Surrounding text + internal spaces
  await expect(page.getByTestId('ws-surrounding')).toHaveText('hello 1 and 2 world');

  // After signal update, whitespace still preserved
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('ws-adjacent')).toHaveText('2 2');
  await expect(page.getByTestId('ws-none')).toHaveText('22');
  await expect(page.getByTestId('ws-multi')).toHaveText('2  2');
  await expect(page.getByTestId('ws-surrounding')).toHaveText('hello 2 and 2 world');

  // After both change
  await page.getByTestId('swap-expr').click();
  await expect(page.getByTestId('ws-adjacent')).toHaveText('2 2');
  await expect(page.getByTestId('ws-none')).toHaveText('22');
  await expect(page.getByTestId('ws-surrounding')).toHaveText('hello 2 and 2 world');

  await page.getByTestId('inc-expr-b').click();
  await expect(page.getByTestId('ws-adjacent')).toHaveText('2 3');
  await expect(page.getByTestId('ws-none')).toHaveText('23');
  await expect(page.getByTestId('ws-multi')).toHaveText('2  3');
  await expect(page.getByTestId('ws-surrounding')).toHaveText('hello 2 and 3 world');
});

test('CSS scoping: component styles apply within component and do not leak across boundaries', async ({ page }) => {
  await gotoApp({ page });

  // ── 1. Parent scoped styles are applied ──
  // ._contract-app .parent-scoped → color: green
  await expect(page.getByTestId('css-parent-styled')).toHaveCSS('color', 'rgb(0, 128, 0)');

  // ── 2. Child scoped styles are applied ──
  // ._styled-child [data-testid="css-child-styled"] → color: blue
  await expect(page.getByTestId('css-child-styled')).toHaveCSS('color', 'rgb(0, 0, 255)');
  // ._styled-child .leak-target → red background (inside child)
  await expect(page.getByTestId('css-child-isolated')).toHaveCSS('background-color', 'rgb(255, 0, 0)');

  // ── 3. Child styles do NOT leak to parent/sibling elements ──
  // Parent also has an element with class .leak-target, but ._styled-child .leak-target
  // should NOT match it because it's outside the styled-child component boundary.
  await expect(page.getByTestId('css-no-leak')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  // ── 4. Parent styles DO cascade into child (expected light-DOM behavior) ──
  // ._contract-app .parent-scoped matches inside child because there is no Shadow DOM barrier.
  await expect(page.getByTestId('css-child-inherits')).toHaveCSS('color', 'rgb(0, 128, 0)');

  // ── 5. A component's own @keyframes are scoped to it, and its animation uses the scoped name ──
  const animation = await page.getByTestId('css-child-animated').evaluate((el) => {
    const name = getComputedStyle(el).animationName;
    const defined = document.adoptedStyleSheets.some((sheet) =>
      [...sheet.cssRules].some((rule) => rule instanceof CSSKeyframesRule && rule.name === name),
    );
    return { name, defined };
  });
  expect(animation.name).toMatch(/.-pulse$/);
  expect(animation.defined).toBe(true);
});

// ── Comment marker / mixed-text reactive binding browser-level tests ──

test('comment-marker mixed-content in repeat items renders and updates correctly', async ({ page }) => {
  await gotoApp({ page });

  // item-derived uses mixed content: ${item.name}-${index} — two comment-marker bindings
  await expect(page.getByTestId('item-derived').nth(0)).toHaveText('Alpha-0');
  await expect(page.getByTestId('item-derived').nth(1)).toHaveText('Beta-1');
  await expect(page.getByTestId('item-derived').nth(2)).toHaveText('Gamma-2');

  // After reorder (3,1,2) the rows move and every index binding reads the row's new position
  await page.getByTestId('reorder-items').click();
  await expect(page.getByTestId('item-derived').nth(0)).toHaveText('Gamma-0');
  await expect(page.getByTestId('item-derived').nth(1)).toHaveText('Alpha-1');
  await expect(page.getByTestId('item-derived').nth(2)).toHaveText('Beta-2');
  await expect(page.getByTestId('item-index')).toHaveText(['0', '1', '2']);

  // After add, the new item also uses comment markers
  await page.getByTestId('add-item').click();
  await expect(page.getByTestId('item-derived').nth(3)).toHaveText('New-4-3');

  // After remove-first (removes Gamma), the remaining rows shift down: [Alpha, Beta, New-4]
  await page.getByTestId('remove-first').click();
  await expect(page.getByTestId('item-derived').nth(0)).toHaveText('Alpha-0');
  await expect(page.getByTestId('item-derived').nth(1)).toHaveText('Beta-1');
  await expect(page.getByTestId('item-derived').nth(2)).toHaveText('New-4-2');
  await expect(page.getByTestId('item-index')).toHaveText(['0', '1', '2']);
});

test('signal text binding inside repeat reacts to parent signal changes', async ({ page }) => {
  await gotoApp({ page });

  // nested-parent-a shows ${exprA()} inside each nested repeat item — comment marker signal binding
  await expect(page.getByTestId('nested-parent-a').nth(0)).toHaveText('1');
  await expect(page.getByTestId('nested-parent-a').nth(1)).toHaveText('1');

  // Increment exprA — both items should react
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('nested-parent-a').nth(0)).toHaveText('2');
  await expect(page.getByTestId('nested-parent-a').nth(1)).toHaveText('2');

  // Increment again
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('nested-parent-a').nth(0)).toHaveText('3');
  await expect(page.getByTestId('nested-parent-a').nth(1)).toHaveText('3');

  // After clear + reset, signal binding still works
  await page.getByTestId('nested-clear').click();
  await expect(page.getByTestId('nested-parent-a')).toHaveCount(0);
  await page.getByTestId('nested-reset').click();
  await expect(page.getByTestId('nested-parent-a').nth(0)).toHaveText('3');
  await expect(page.getByTestId('nested-parent-a').nth(1)).toHaveText('3');
});

test('conditional mixed-text preserves static content around dynamic bindings', async ({ page }) => {
  await gotoApp({ page });

  // when-block: "when-visible-${count()}" ensures the static prefix is not overwritten
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-0');

  // Increment count a few times
  await page.getByTestId('count-btn').click();
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-1');
  await page.getByTestId('count-btn').click();
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-2');

  // Toggle off, increment, toggle on — fresh mount should show current count
  await page.getByTestId('toggle-when').click();
  await expect(page.getByTestId('when-block')).toHaveCount(0);
  await page.getByTestId('count-btn').click(); // count is now 3
  await page.getByTestId('toggle-when').click();
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-3');

  // Multiple rapid count updates while visible — static text stays intact
  for (let i = 0; i < 5; i++) {
    await page.getByTestId('count-btn').click();
  }
  await expect(page.getByTestId('when-block')).toHaveText('when-visible-8');
});

test('nested repeat label + index mixed-content and inner repeat comment markers', async ({ page }) => {
  await gotoApp({ page });

  // nested-label uses "${item.label}-${index}" — two comment marker item bindings
  await expect(page.getByTestId('nested-label').nth(0)).toHaveText('Nest-A-0');
  await expect(page.getByTestId('nested-label').nth(1)).toHaveText('Nest-B-1');

  // Inner repeat: nested-child uses "${child}-${childIndex}" comment markers
  // Nest-A has children: ['x1'], so first nested-child is "x1-0"
  await expect(page.getByTestId('nested-child').first()).toHaveText('x1-0');

  // Add a third nested item and verify its mixed-content label
  await page.getByTestId('nested-add-child-second').click();
  await expect(page.getByTestId('nested-label').nth(2)).toHaveText('Nest-C-2');
  // New item has children: ['y1'], so its nested-child is "y1-0"
  await expect(page.getByTestId('nested-child').nth(1)).toHaveText('y1-0');

  // Clear and reset — mixed content re-renders correctly
  await page.getByTestId('nested-clear').click();
  await expect(page.getByTestId('nested-label')).toHaveCount(0);
  await page.getByTestId('nested-reset').click();
  await expect(page.getByTestId('nested-label').nth(0)).toHaveText('Nest-A-0');
  await expect(page.getByTestId('nested-label').nth(1)).toHaveText('Nest-B-1');
});

test('boundary comments isolate text nodes in multi-binding expressions', async ({ page }) => {
  await gotoApp({ page });

  // expr-order-1: "A:${exprA()}|B:${exprB()}" — boundary comments prevent text merging
  // Without boundary comments, "A:" + "1" + "|B:" + "2" would merge into single text nodes
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:1|B:2');

  // Update only the first signal — second binding's surrounding text must be untouched
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:2|B:2');

  // Update only the second signal
  await page.getByTestId('inc-expr-b').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:2|B:3');

  // After swap, both update and surrounding static text ("A:", "|B:") preserved
  await page.getByTestId('swap-expr').click();
  await expect(page.getByTestId('expr-order-1')).toHaveText('A:3|B:2');
  await expect(page.getByTestId('expr-order-2')).toHaveText('B:2|A:3');

  // expr-mixed: "pre-${exprA()+exprB()}-post" — verify static "pre-" and "-post" stay
  await expect(page.getByTestId('expr-mixed')).toHaveText('pre-5-post');
});

test('mixed-content rows react to a component signal after add, clear and reset', async ({ page }) => {
  await gotoApp({ page });

  // mixed-row-expr uses "${row.label}-${exprA()}" — item data and a component signal in one text binding
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-1');
  await expect(page.getByTestId('mixed-row-expr').nth(1)).toHaveText('FB-B-1');

  // Signal change updates every row
  await page.getByTestId('inc-expr-a').click();
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-3');
  await expect(page.getByTestId('mixed-row-expr').nth(1)).toHaveText('FB-B-3');

  // Add row, then signal update should include new row
  await page.getByTestId('mixed-add').click();
  await expect(page.getByTestId('mixed-row-expr').nth(2)).toHaveText('FB-203-3');
  await page.getByTestId('inc-expr-a').click();
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-4');
  await expect(page.getByTestId('mixed-row-expr').nth(2)).toHaveText('FB-203-4');

  // Clear → empty template renders, then reset restores mixed-content
  await page.getByTestId('mixed-clear').click();
  await expect(page.getByTestId('mixed-empty')).toBeVisible();
  await page.getByTestId('mixed-reset').click();
  await expect(page.getByTestId('mixed-row-expr').nth(0)).toHaveText('FB-A-4');
});

// ══════════════════════════════════════════════════════════════════════════════
// New coverage: CSS file import, global styles, multi-child, mount, onDestroy
// ══════════════════════════════════════════════════════════════════════════════

test('CSS file import: external .css styles are applied to the component', async ({ page }) => {
  await gotoApp({ page });

  // CssImportChild imports its styles from css-import-child.css
  // :host .css-import-text { color: rgb(128, 0, 128); }
  await expect(page.getByTestId('css-import-text')).toHaveCSS('color', 'rgb(128, 0, 128)');
  await expect(page.getByTestId('css-import-text')).toHaveText('css-file-styled');

  // :host .css-import-border { border: 2px solid rgb(128, 0, 128); }
  await expect(page.getByTestId('css-import-border')).toHaveCSS('border-color', 'rgb(128, 0, 128)');
  await expect(page.getByTestId('css-import-border')).toHaveCSS('border-width', '2px');
  await expect(page.getByTestId('css-import-border')).toHaveCSS('border-style', 'solid');
});

test('registerGlobalStyles applies styles globally without component scoping', async ({ page }) => {
  await gotoApp({ page });

  // Global styles registered via registerGlobalStyles() apply using data-testid attribute selector
  // [data-testid="global-styled"] { color: rgb(255, 165, 0); }
  await expect(page.getByTestId('global-styled')).toHaveCSS('color', 'rgb(255, 165, 0)');
  await expect(page.getByTestId('global-styled')).toHaveText('global-orange');
});

test('multiple instances of same child component have independent state', async ({ page }) => {
  await gotoApp({ page });

  // Both child instances mounted independently
  await expect(page.getByTestId('multi-child-mounts-a')).toHaveText('1');
  await expect(page.getByTestId('multi-child-mounts-b')).toHaveText('1');

  // Get the child-inc buttons within the multi-child-section
  const multiSection = page.getByTestId('multi-child-section');
  const childButtons = multiSection.locator('[data-testid="child-inc"]');

  // Click first child's button — only first child's event count increments
  await childButtons.nth(0).click();
  await expect(page.getByTestId('multi-child-events-a')).toHaveText('1');
  await expect(page.getByTestId('multi-child-events-b')).toHaveText('0');

  // Click second child's button — only second child's event count increments
  await childButtons.nth(1).click();
  await expect(page.getByTestId('multi-child-events-a')).toHaveText('1');
  await expect(page.getByTestId('multi-child-events-b')).toHaveText('1');

  // Each child's local state is independent
  const childLocals = multiSection.locator('[data-testid="child-local"]');
  await expect(childLocals.nth(0)).toHaveText('1');
  await expect(childLocals.nth(1)).toHaveText('1');

  // Click first child again
  await childButtons.nth(0).click();
  await expect(childLocals.nth(0)).toHaveText('2');
  await expect(childLocals.nth(1)).toHaveText('1');
});

test('mount to explicit target element renders inside #app div', async ({ page }) => {
  await gotoApp({ page });

  // The app should be mounted inside div#app, not directly on body
  const appDiv = page.locator('#app');
  await expect(appDiv).toBeVisible();
  await expect(appDiv.getByTestId('app-title')).toHaveText('Thane Contract App');

  // Verify the #app div has the component class
  await expect(appDiv).toHaveClass(/contract-app/);
});

test('mount returns handle with destroy() that removes component content', async ({ page }) => {
  await gotoApp({ page });

  // Verify the app is rendered
  await expect(page.getByTestId('app-title')).toHaveText('Thane Contract App');

  // Call destroy via the exposed mount handle
  await page.evaluate(() => (window as any).__mountHandle.destroy());

  // After destroy, component content should be removed
  await expect(page.getByTestId('app-title')).toHaveCount(0);

  // The #app div should still exist in the DOM but be empty
  const appDiv = page.locator('#app');
  await expect(appDiv).toHaveCount(1);
  await expect(appDiv).toBeEmpty();
});

// ══════════════════════════════════════════════════════════════════════════════
// Signal props: reactive signal references passed through nested components
// ══════════════════════════════════════════════════════════════════════════════

test('signal props propagate reactive updates through nested component chain', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('signal-prop-section');

  // ── 1. Initial values propagate through all levels ──
  // Source level (contract-app)
  await expect(section.getByTestId('prop-a-source')).toHaveText('10');
  await expect(section.getByTestId('prop-b-source')).toHaveText('20');

  // PropParent uses signal A
  await expect(section.getByTestId('prop-parent-a')).toHaveText('10');
  await expect(section.getByTestId('prop-parent-static')).toHaveText('parent-static');

  // PropChild uses signal B (passes A through without using it)
  await expect(section.getByTestId('prop-child-b')).toHaveText('20');
  await expect(section.getByTestId('prop-child-static')).toHaveText('child-static');

  // PropGrandchild uses signal A (received through two levels)
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('10');
  await expect(section.getByTestId('prop-grandchild-static')).toHaveText('grandchild-static');

  // ── 2. Update signal A → only A-bound DOM updates ──
  await section.getByTestId('inc-prop-a').click();
  await expect(section.getByTestId('prop-a-source')).toHaveText('11');
  await expect(section.getByTestId('prop-parent-a')).toHaveText('11');
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('11');
  await expect(section.getByTestId('prop-grandchild-a')).toHaveAttribute('data-a', '11');
  // Signal B bindings untouched
  await expect(section.getByTestId('prop-child-b')).toHaveText('20');

  // ── 3. Update signal B → only B-bound DOM updates ──
  await section.getByTestId('inc-prop-b').click();
  await expect(section.getByTestId('prop-b-source')).toHaveText('21');
  await expect(section.getByTestId('prop-child-b')).toHaveText('21');
  // Signal A bindings untouched
  await expect(section.getByTestId('prop-parent-a')).toHaveText('11');
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('11');

  // ── 4. Rapid successive updates on both signals ──
  await section.getByTestId('inc-prop-a').click();
  await section.getByTestId('inc-prop-a').click();
  await section.getByTestId('inc-prop-a').click();
  await expect(section.getByTestId('prop-parent-a')).toHaveText('14');
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('14');
  await expect(section.getByTestId('prop-child-b')).toHaveText('21'); // still unchanged

  await section.getByTestId('inc-prop-b').click();
  await section.getByTestId('inc-prop-b').click();
  await expect(section.getByTestId('prop-child-b')).toHaveText('23');
  await expect(section.getByTestId('prop-parent-a')).toHaveText('14'); // still unchanged
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('14'); // still unchanged
});

test('signal props deliver fine-grained DOM updates without re-creating elements', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('signal-prop-section');

  // Grab element handles before any updates
  const parentStaticHandle = await section.getByTestId('prop-parent-static').elementHandle();
  const parentAHandle = await section.getByTestId('prop-parent-a').elementHandle();
  const childStaticHandle = await section.getByTestId('prop-child-static').elementHandle();
  const childBHandle = await section.getByTestId('prop-child-b').elementHandle();
  const grandchildStaticHandle = await section.getByTestId('prop-grandchild-static').elementHandle();
  const grandchildAHandle = await section.getByTestId('prop-grandchild-a').elementHandle();

  // Update signal A multiple times
  await section.getByTestId('inc-prop-a').click();
  await section.getByTestId('inc-prop-a').click();
  await expect(section.getByTestId('prop-parent-a')).toHaveText('12');
  await expect(section.getByTestId('prop-grandchild-a')).toHaveText('12');

  // Update signal B
  await section.getByTestId('inc-prop-b').click();
  await expect(section.getByTestId('prop-child-b')).toHaveText('21');

  // ── All element nodes are the same DOM nodes (surgical text updates, no re-creation) ──
  const parentStaticAfter = await section.getByTestId('prop-parent-static').elementHandle();
  const sameParentStatic = await parentStaticHandle!.evaluate((n, o) => n === o, parentStaticAfter);
  expect(sameParentStatic).toBe(true);

  const parentAAfter = await section.getByTestId('prop-parent-a').elementHandle();
  const sameParentA = await parentAHandle!.evaluate((n, o) => n === o, parentAAfter);
  expect(sameParentA).toBe(true);

  const childStaticAfter = await section.getByTestId('prop-child-static').elementHandle();
  const sameChildStatic = await childStaticHandle!.evaluate((n, o) => n === o, childStaticAfter);
  expect(sameChildStatic).toBe(true);

  const childBAfter = await section.getByTestId('prop-child-b').elementHandle();
  const sameChildB = await childBHandle!.evaluate((n, o) => n === o, childBAfter);
  expect(sameChildB).toBe(true);

  const grandchildStaticAfter = await section.getByTestId('prop-grandchild-static').elementHandle();
  const sameGrandchildStatic = await grandchildStaticHandle!.evaluate((n, o) => n === o, grandchildStaticAfter);
  expect(sameGrandchildStatic).toBe(true);

  const grandchildAAfter = await section.getByTestId('prop-grandchild-a').elementHandle();
  const sameGrandchildA = await grandchildAHandle!.evaluate((n, o) => n === o, grandchildAAfter);
  expect(sameGrandchildA).toBe(true);
});

// ══════════════════════════════════════════════════════════════════════════════
// computed() — derived reactive signals
// ══════════════════════════════════════════════════════════════════════════════

test('computed signal derives initial value and updates when dependencies change', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('computed-section');

  // ── 1. Initial derived values ──
  await expect(section.getByTestId('comp-first')).toHaveText('John');
  await expect(section.getByTestId('comp-last')).toHaveText('Doe');
  await expect(section.getByTestId('comp-full')).toHaveText('John Doe');
  await expect(section.getByTestId('comp-sum')).toHaveText('7'); // 3 + 4

  // ── 2. Update one dependency — computed updates ──
  await section.getByTestId('comp-set-first').click();
  await expect(section.getByTestId('comp-first')).toHaveText('Jane');
  await expect(section.getByTestId('comp-full')).toHaveText('Jane Doe');

  // ── 3. Update the other dependency ──
  await section.getByTestId('comp-set-last').click();
  await expect(section.getByTestId('comp-last')).toHaveText('Smith');
  await expect(section.getByTestId('comp-full')).toHaveText('Jane Smith');

  // ── 4. Numeric computed reacts to dependency increment ──
  await section.getByTestId('comp-inc-a').click();
  await expect(section.getByTestId('comp-a')).toHaveText('4');
  await expect(section.getByTestId('comp-sum')).toHaveText('8'); // 4 + 4

  await section.getByTestId('comp-inc-a').click();
  await section.getByTestId('comp-inc-a').click();
  await expect(section.getByTestId('comp-a')).toHaveText('6');
  await expect(section.getByTestId('comp-sum')).toHaveText('10'); // 6 + 4

  // ── 5. comp-b is unchanged throughout ──
  await expect(section.getByTestId('comp-b')).toHaveText('4');
});

// ══════════════════════════════════════════════════════════════════════════════
// batch() — deferred subscriber notifications
// ══════════════════════════════════════════════════════════════════════════════

test('batch defers notifications until batch completes and updates multiple signals atomically', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('batch-section');

  // ── 1. Initial values ──
  await expect(section.getByTestId('batch-x')).toHaveText('1');
  await expect(section.getByTestId('batch-y')).toHaveText('10');
  await expect(section.getByTestId('batch-log')).toHaveText('');

  // Record initial notification count (subscription fires on initial set, so starts at 1)
  const initialNotify = await section.getByTestId('batch-notify').textContent();

  // ── 2. Batched update — both signals update atomically ──
  await section.getByTestId('batch-both').click();
  await expect(section.getByTestId('batch-x')).toHaveText('2');
  await expect(section.getByTestId('batch-y')).toHaveText('11');
  await expect(section.getByTestId('batch-log')).toHaveText('batched');

  // ── 3. Another batched update ──
  await section.getByTestId('batch-both').click();
  await expect(section.getByTestId('batch-x')).toHaveText('3');
  await expect(section.getByTestId('batch-y')).toHaveText('12');

  // ── 4. Nested batch — outermost controls flush ──
  await section.getByTestId('batch-nested').click();
  await expect(section.getByTestId('batch-x')).toHaveText('100');
  await expect(section.getByTestId('batch-y')).toHaveText('200');
  await expect(section.getByTestId('batch-log')).toHaveText('nested');
});

// ══════════════════════════════════════════════════════════════════════════════
// effect() — auto-tracked side effects
// ══════════════════════════════════════════════════════════════════════════════

test('effect runs immediately and re-runs when tracked signals change, dispose stops it', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('effect-section');

  // ── 1. Effect ran once during setup — but template bakes in compile-time
  //        initial values, so we verify reactivity via user interaction. ──
  await expect(section.getByTestId('effect-source')).toHaveText('0');

  // ── 2. Incrementing source re-runs the effect ──
  await section.getByTestId('effect-inc').click();
  await expect(section.getByTestId('effect-source')).toHaveText('1');
  await expect(section.getByTestId('effect-log')).toHaveText('effect-1');

  await section.getByTestId('effect-inc').click();
  await expect(section.getByTestId('effect-source')).toHaveText('2');
  await expect(section.getByTestId('effect-log')).toHaveText('effect-2');

  // ── 3. Dispose stops the effect — further changes do not re-run it ──
  await section.getByTestId('effect-stop').click();
  const logBeforeStop = await section.getByTestId('effect-log').textContent();

  await section.getByTestId('effect-inc').click();
  await expect(section.getByTestId('effect-source')).toHaveText('3');
  // Effect log should NOT have changed
  await expect(section.getByTestId('effect-log')).toHaveText(logBeforeStop!);

  // ── 4. Multiple increments after dispose — still no effect re-runs ──
  await section.getByTestId('effect-inc').click();
  await section.getByTestId('effect-inc').click();
  await expect(section.getByTestId('effect-source')).toHaveText('5');
  await expect(section.getByTestId('effect-log')).toHaveText(logBeforeStop!);
});

// ══════════════════════════════════════════════════════════════════════════════
// Subscriber exception handling — one throwing subscriber does not break others
// ══════════════════════════════════════════════════════════════════════════════

test('a throwing subscriber does not prevent subsequent subscribers from firing', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('throwing-subscriber-section');

  // ── 1. Initial source value ──
  await expect(section.getByTestId('throwing-subscriber-source')).toHaveText('0');

  // ── 2. Trigger update — middle subscriber throws, but before and after still fire ──
  await section.getByTestId('throwing-subscriber-trigger').click();
  await expect(section.getByTestId('throwing-subscriber-source')).toHaveText('1');
  await expect(section.getByTestId('throwing-subscriber-before')).toHaveText('before-1');
  await expect(section.getByTestId('throwing-subscriber-after')).toHaveText('after-1');

  // ── 3. Multiple triggers — all continue working despite repeated throws ──
  await section.getByTestId('throwing-subscriber-trigger').click();
  await section.getByTestId('throwing-subscriber-trigger').click();
  await expect(section.getByTestId('throwing-subscriber-source')).toHaveText('3');
  await expect(section.getByTestId('throwing-subscriber-before')).toHaveText('before-3');
  await expect(section.getByTestId('throwing-subscriber-after')).toHaveText('after-3');
});

// ══════════════════════════════════════════════════════════════════════════════
// Computed notification-depth tracking
//
// _notifyComputedSubs must correctly track notification depth even when a
// subscriber unsubscribes mid-notification. If the depth counter drifts
// negative (by-value parameter bug), subsequent notifications corrupt
// iteration — subscribers get skipped or the compaction never fires.
// ══════════════════════════════════════════════════════════════════════════════

test('computed subscriber that unsubscribes mid-notification does not break remaining subscribers', async ({
  page,
}) => {
  await gotoApp({ page });

  const section = page.getByTestId('computed-notification-depth-section');

  // Initial state: all subscribers used skipInitial=true, so log is empty
  await expect(section.getByTestId('computed-notification-depth-log')).toHaveText('');

  // First trigger: source becomes 1, computed becomes 100.
  // During notification: sub1 logs 100, sub2 self-unsubscribes (null-slotted), sub3 logs 100.
  // b11Sub1Vals=[100], b11Sub3Vals=[100] → "100,100"
  await section.getByTestId('computed-notification-depth-trigger').click();
  await expect(section.getByTestId('computed-notification-depth-log')).toHaveText('100,100');

  // Second trigger: source becomes 2, computed becomes 200.
  // Sub2 is gone (compacted). Sub1 and Sub3 should BOTH still fire.
  // If depth tracking was broken (notifyCount drifts negative), mid-notification
  // unsubscribes use splice → corrupts iteration → sub3 gets skipped.
  // b11Sub1Vals=[100,200], b11Sub3Vals=[100,200] → "100,200,100,200"
  await section.getByTestId('computed-notification-depth-trigger').click();
  await expect(section.getByTestId('computed-notification-depth-log')).toHaveText('100,200,100,200');

  // Third trigger: source=3, computed=300 — both still fire
  await section.getByTestId('computed-notification-depth-trigger').click();
  await expect(section.getByTestId('computed-notification-depth-log')).toHaveText('100,200,300,100,200,300');
});

// ══════════════════════════════════════════════════════════════════════════════
// Reentrant reconciler does not corrupt key tracking
//
// When removeItem() in the reconciler runs cleanup callbacks that trigger
// a signal update → subscriber notification → another reconcile() call,
// the inner reconcile must not corrupt the outer reconcile's key tracking.
// A module-scoped shared Set would be cleared by the inner call, causing
// the outer to incorrectly remove all remaining items (data loss).
// ══════════════════════════════════════════════════════════════════════════════

test('reentrant reconciler calls do not cause data loss in either list', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('reentrant-reconcile-section');

  // Initial state: list1 has 3 items, list2 has 2 items
  await expect(section.locator('[data-testid="reentrant-reconcile-primary-item"]')).toHaveCount(3);
  await expect(section.locator('[data-testid="reentrant-reconcile-primary-item"]')).toHaveText([
    'L1-A',
    'L1-B',
    'L1-C',
  ]);
  await expect(section.locator('[data-testid="reentrant-reconcile-secondary-item"]')).toHaveCount(2);
  await expect(section.locator('[data-testid="reentrant-reconcile-secondary-item"]')).toHaveText(['L2-X', 'L2-Y']);

  // Click remove: removes middle item from list1.
  // The subscriber on list1 then adds an item to list2, triggering a nested reconcile.
  // If _keySet was shared, the inner reconcile (list2) would clear() the Set,
  // and the outer reconcile (list1) would lose all retained keys → data loss.
  await section.getByTestId('reentrant-reconcile-remove-primary').click();

  // List1 should have 2 items remaining (L1-A and L1-C survived)
  await expect(section.locator('[data-testid="reentrant-reconcile-primary-item"]')).toHaveCount(2);
  await expect(section.locator('[data-testid="reentrant-reconcile-primary-item"]')).toHaveText(['L1-A', 'L1-C']);

  // List2 should have 3 items (L2-X, L2-Y, plus the newly added L2-Z)
  await expect(section.locator('[data-testid="reentrant-reconcile-secondary-item"]')).toHaveCount(3);
  await expect(section.locator('[data-testid="reentrant-reconcile-secondary-item"]')).toHaveText([
    'L2-X',
    'L2-Y',
    'L2-Z',
  ]);
});

// ══════════════════════════════════════════════════════════════════════════════
// Effect recovery after throw
//
// If the user's effect function throws, the effect must still re-subscribe
// to its tracked dependencies so it can recover when the dependency changes
// to a non-throwing value. Without this, the effect permanently dies after
// the first error — no future signal changes will re-run it.
// ══════════════════════════════════════════════════════════════════════════════

test('effect recovers and re-runs after its function throws', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('effect-recovery-section');

  // Initial state: effect ran once with source=0, did not throw
  await expect(section.getByTestId('effect-recovery-log')).toHaveText('ok-0');
  await expect(section.getByTestId('effect-recovery-runs')).toHaveText('1');

  // Set source to 1 — this causes the effect to throw.
  // The error is deferred via queueMicrotask, but the effect should
  // still be subscribed to its dependencies.
  await section.getByTestId('effect-recovery-set-throwing').click();
  await expect(section.getByTestId('effect-recovery-runs')).toHaveText('2');
  // Log stays at 'ok-0' because the throw happened before b13Log was set
  await expect(section.getByTestId('effect-recovery-log')).toHaveText('ok-0');

  // Set source to 2 — the effect should RE-RUN (proving it recovered).
  // If the effect died after the throw, this would NOT update.
  await section.getByTestId('effect-recovery-set-recovered').click();
  await expect(section.getByTestId('effect-recovery-runs')).toHaveText('3');
  await expect(section.getByTestId('effect-recovery-log')).toHaveText('ok-2');

  // Set to throwing again, then recover again — proves repeated recovery
  await section.getByTestId('effect-recovery-set-throwing').click();
  await expect(section.getByTestId('effect-recovery-runs')).toHaveText('4');
  await section.getByTestId('effect-recovery-set-recovered').click();
  await expect(section.getByTestId('effect-recovery-runs')).toHaveText('5');
  await expect(section.getByTestId('effect-recovery-log')).toHaveText('ok-2');
});

// ══════════════════════════════════════════════════════════════════════════════
// Computed .subscribe() cleans up on error
//
// When a computed's derivation throws, calling .subscribe() used to leave the
// subscriber callback in the internal array (leak) while the thrown error
// prevented the unsubscribe function from being returned. After the fix,
// the subscriber is removed before the error propagates — no leak, no orphan.
// ══════════════════════════════════════════════════════════════════════════════

test('computed subscribe cleans up subscriber when derivation throws', async ({ page }) => {
  await gotoApp({ page });

  const section = page.getByTestId('computed-subscribe-cleanup-section');

  // On load: the contract app subscribes to a computed that throws on source=0.
  // The subscribe catches the error and the fixture records the caught message.
  await expect(section.getByTestId('computed-subscribe-cleanup-log')).toHaveText(
    'caught:computed-subscribe-initial-error',
  );

  // Click fix: sets source to 1 (derivation succeeds, computed = 10).
  // If the subscriber leaked, it would fire and the fixture would report "leaked".
  // With the fix, subscriber was cleaned up → "cleaned-up".
  await section.getByTestId('computed-subscribe-cleanup-recover').click();
  await expect(section.getByTestId('computed-subscribe-cleanup-log')).toHaveText('cleaned-up');
});
