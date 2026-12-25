/**
 * `thane build --prod --prerender`: what a prerendered page holds, and how the app takes it over once its script
 * has arrived. The site (e2e/prerender-app) has a banner mounted on its own, a shell, a page with a form, a page
 * that is loaded lazily, a route with a parameter, a route that redirects and one whose guard says no; the single
 * app (e2e/prerender-single-app) has no routes, and the routes app (e2e/prerender-routes-app) no shell.
 */
import { expect, test, type Page } from '@playwright/test';
import process from 'process';

const portBase = process.env.E2E_PORT_BASE ? Number(process.env.E2E_PORT_BASE) : 4173;
const SINGLE = `http://127.0.0.1:${portBase + 21}`;
const ROUTES = `http://127.0.0.1:${portBase + 22}`;

/** Holds the scripts that match back, as a slow line would, until the function it gives is called */
const hold = async (page: Page, scripts: RegExp = /\.js$/): Promise<() => void> => {
  let release!: () => void;
  const released = new Promise<void>((done) => (release = done));
  await page.route(
    (url) => scripts.test(url.pathname),
    async (route) => {
      await released;
      await route.continue();
    },
  );
  return release;
};

/** Opens a page without waiting for its scripts: what it came with is on screen */
const open = (page: Page, url: string) => page.goto(url, { waitUntil: 'commit' });

const takenOver = (page: Page) => expect(page.locator('style[data-thane-prerender]')).toHaveCount(0);

test.describe('what a prerendered page holds', () => {
  test('the content the app shows on the route, with its head', async ({ request }) => {
    const about = await (await request.get('/about')).text();
    expect(about).toContain('<title>About</title>');
    expect(about).toContain('<h1 class="pr-about-title">About</h1>');
    expect(about).toContain('<nav class="pr-nav">');
    // What the page's own markup held stays, before the app's content
    expect(about.indexOf('<p class="pr-static">Before the app</p>')).toBeLessThan(
      about.indexOf('<nav class="pr-nav">'),
    );
    expect(about).toContain('<script type="module" src="/main-');
  });

  test('the styles its content needs: the site stylesheet and the components own', async ({ request }) => {
    const about = await (await request.get('/about')).text();
    expect(about).not.toContain('rel="stylesheet"');
    expect(about).toMatch(/letter-spacing:\s*3px/);
    // A relative address in the stylesheet is one from the stylesheet's folder
    expect(about).toMatch(/url\(["']?\/assets\/dot\.svg["']?\)/);
    expect(about).toMatch(/\.pr-nav\{color:rgb\(1,2,3\)\}/);
    expect(about).toMatch(/\.pr-about-title\{color:rgb\(4,5,6\)\}/);
    // The home page holds its own page's styles, and not another page's
    const home = await (await request.get('/')).text();
    expect(home).not.toContain('pr-about-title');
  });

  test('a page is written as the app shows it while its data loads', async ({ request }) => {
    const home = await (await request.get('/')).text();
    expect(home).toContain('<p class="pr-tip-loading">Loading tip</p>');
    expect(home).not.toContain('pr-tip-failed');
  });

  test('a route the app leaves when it is opened keeps the page the build wrote', async ({ request }) => {
    const redirected = await (await request.get('/old-about')).text();
    expect(redirected).not.toContain('pr-nav');
    expect(redirected).toContain('rel="stylesheet"');
  });

  test('a route whose guard says no keeps the page the build wrote', async ({ request }) => {
    const members = await (await request.get('/members')).text();
    expect(members).not.toContain('pr-nav');
    expect(members).not.toContain('pr-missing');
    expect(members).toContain('rel="stylesheet"');
  });

  test('each page is written as a first visit sees it: no page has what another one stored', async ({ request }) => {
    for (const path of ['/', '/about']) {
      const text = await (await request.get(path)).text();
      // The number stands between the two comments that mark a text binding
      expect(text).toMatch(/class="pr-visits">(?:<!---->)?1</);
    }
  });

  test('200.html is the page without content, for the paths that have none', async ({ request }) => {
    const plain = await (await request.get('/200.html')).text();
    expect(plain).not.toContain('pr-nav');
    expect(plain).toContain('<script type="module" src="/main-');
  });

  test('it shows its content without JavaScript', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto('/about');
    await expect(page.locator('.pr-about-title')).toHaveText('About');
    await expect(page.locator('.pr-about-title')).toHaveCSS('color', 'rgb(4, 5, 6)');
    await expect(page.locator('.pr-nav')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.locator('.pr-static')).toHaveCSS('letter-spacing', '3px');
    await context.close();
  });
});

test.describe('how the app takes a prerendered page over', () => {
  test('the content is on screen before the script, and the app replaces it once', async ({ page }) => {
    await page.route('**/api/tip', (route) => route.fulfill({ json: 'Be kind' }));
    const release = await hold(page);
    await open(page, '/');
    await expect(page.locator('.pr-title')).toHaveText('Home');
    await expect(page.locator('.pr-tip-loading')).toHaveText('Loading tip');
    release();
    await takenOver(page);
    await expect(page.locator('.pr-tip')).toHaveText('Be kind');
    await expect(page.locator('.pr-nav')).toHaveCount(1);
    await expect(page.locator('.pr-title')).toHaveCount(1);
    await expect(page.locator('.pr-static')).toHaveCount(1);
    await expect(page.locator('.pr-setups')).toHaveText('1');
    // The app's own stylesheets do what the page's did
    await expect(page.locator('.pr-nav')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.locator('.pr-static')).toHaveCSS('letter-spacing', '3px');
  });

  test('what was typed, ticked and chosen before the script goes into the app with the focus', async ({ page }) => {
    await page.route('**/api/tip', (route) => route.fulfill({ json: 'Be kind' }));
    const release = await hold(page);
    await open(page, '/');
    await page.locator('.pr-name').fill('Ada');
    await page.locator('.pr-agree').check();
    await page.locator('.pr-plan').selectOption('pro');
    await page.locator('.pr-note').fill('two\nlines');
    await page.locator('.pr-query').fill('milk');
    release();
    await takenOver(page);
    await expect(page.locator('.pr-name')).toHaveValue('Ada');
    await expect(page.locator('.pr-name-out')).toHaveText('Ada');
    await expect(page.locator('.pr-agree')).toBeChecked();
    await expect(page.locator('.pr-agree-out')).toHaveText('yes');
    await expect(page.locator('.pr-plan')).toHaveValue('pro');
    await expect(page.locator('.pr-plan-out')).toHaveText('pro');
    await expect(page.locator('.pr-note')).toHaveValue('two\nlines');
    await expect(page.locator('.pr-note-out')).toHaveText('two lines');
    // A field of the shell, which the user was in last
    await expect(page.locator('.pr-query')).toHaveValue('milk');
    await expect(page.locator('.pr-query-out')).toHaveText('milk');
    await expect(page.locator('.pr-query')).toBeFocused();
    // The fields are the app's: typing on writes the signal
    await page.locator('.pr-name').fill('Ada L');
    await expect(page.locator('.pr-name-out')).toHaveText('Ada L');
  });

  test('a form submitted before the script is not posted, and the app takes the next submit', async ({ page }) => {
    await page.route('**/api/tip', (route) => route.fulfill({ json: 'Be kind' }));
    const release = await hold(page);
    await open(page, '/');
    await page.locator('.pr-name').fill('Ada');
    await page.locator('.pr-name').press('Enter');
    await page.locator('.pr-save').click();
    expect(new URL(page.url()).search).toBe('');
    await expect(page.locator('.pr-name')).toHaveValue('Ada');
    release();
    await takenOver(page);
    await expect(page.locator('.pr-saved')).toHaveText('');
    await page.locator('.pr-save').click();
    await expect(page.locator('.pr-saved')).toHaveText('saved Ada');
    expect(new URL(page.url()).search).toBe('');
  });

  test('a lazy page: the shell is the app’s at once, and the page’s content stays until the page has loaded', async ({
    page,
  }) => {
    const release = await hold(page, /\/about-[^/]*\.js$/);
    await open(page, '/about');
    // The app has started: its shell is in the document and takes a click, around the content the page came with
    await expect(page.locator('.pr-shell-mounted')).toHaveText('true');
    await page.locator('.pr-shell-count').click();
    await expect(page.locator('.pr-shell-count')).toHaveText('Shell 1');
    await expect(page.locator('.pr-nav')).toHaveCount(1);
    // The banner has been taken over, and the page's content still has the styles the page carried for it
    await expect(page.locator('style[data-thane-prerender]')).toHaveCount(1);
    await expect(page.locator('.pr-about-title')).toHaveText('About');
    await expect(page.locator('.pr-about-title')).toHaveCSS('color', 'rgb(4, 5, 6)');
    await expect(page.locator('.pr-banner-text')).toHaveCSS('color', 'rgb(7, 8, 9)');
    await expect(page.locator('.pr-count')).toHaveText('Clicked 0');
    await page.locator('.pr-query').fill('held');
    await expect(page.locator('.pr-query-out')).toHaveText('held');
    release();
    await takenOver(page);
    await expect(page.locator('.pr-nav')).toHaveCount(1);
    await expect(page.locator('.pr-about-title')).toHaveCount(1);
    await expect(page.locator('.pr-query-out')).toHaveText('held');
    await page.locator('.pr-count').click();
    await expect(page.locator('.pr-count')).toHaveText('Clicked 1');
    // And the app goes on as an app: a link changes the page without loading one
    await page.locator('.pr-to-home').click();
    await expect(page.locator('.pr-title')).toHaveText('Home');
    await expect(page.locator('.pr-setups')).toHaveText('1');
  });

  test('a field the user only clicked into keeps the value the app has for it', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('pr-draft', 'from last time'));
    const release = await hold(page);
    await open(page, '/about');
    // The page was written by a browser without that visit: its field is empty
    await expect(page.locator('.pr-draft')).toHaveValue('');
    await page.locator('.pr-draft').click();
    release();
    await takenOver(page);
    await expect(page.locator('.pr-draft')).toHaveValue('from last time');
    await expect(page.locator('.pr-draft-out')).toHaveText('from last time');
    await expect(page.locator('.pr-draft')).toBeFocused();
  });

  test('a link clicked while the first page loads shows the page it leads to', async ({ page }) => {
    await page.route('**/api/tip', (route) => route.fulfill({ json: 'Be kind' }));
    const release = await hold(page, /\/about-[^/]*\.js$/);
    await open(page, '/about');
    await expect(page.locator('.pr-shell-mounted')).toHaveText('true');
    await page.locator('.pr-to-home').click();
    await expect(page.locator('.pr-title')).toHaveText('Home');
    await expect(page.locator('.pr-about-title')).toHaveCount(0);
    await takenOver(page);
    release();
    await expect(page.locator('.pr-tip')).toHaveText('Be kind');
    await expect(page.locator('.pr-title')).toHaveCount(1);
    await expect(page.locator('.pr-about-title')).toHaveCount(0);
    await expect(page.locator('.pr-nav')).toHaveCount(1);
  });

  test('the page is where the user scrolled it', async ({ page }) => {
    await page.route('**/api/tip', (route) => route.fulfill({ json: 'Be kind' }));
    const release = await hold(page);
    await open(page, '/');
    await expect(page.locator('.pr-title')).toHaveText('Home');
    await page.evaluate(() => scrollTo(0, 700));
    release();
    await takenOver(page);
    await expect(page.locator('.pr-tip')).toHaveText('Be kind');
    expect(await page.evaluate(() => scrollY)).toBe(700);
  });

  test('a visit to a section ends there, and a reader who has scrolled on since stays', async ({ page }) => {
    // Not every browser goes to the section before the page is complete, which it is once its scripts have run
    await open(page, '/#end');
    await takenOver(page);
    await expect(page.locator('.pr-end')).toBeInViewport();

    // The first page is lazy here: its content, written by the build, is on screen while its script is on its way
    const release = await hold(page, /\/about-[^/]*\.js$/);
    await open(page, '/about#more');
    await expect(page.locator('.pr-shell-mounted')).toHaveText('true');
    await expect(page.locator('.pr-more')).toBeInViewport();
    await page.mouse.move(100, 100);
    await page.mouse.wheel(0, -900);
    await expect(page.locator('.pr-more')).not.toBeInViewport();
    await page.waitForTimeout(300);
    const top = await page.evaluate(() => scrollY);
    release();
    await takenOver(page);
    await expect(page.locator('.pr-more')).toHaveCount(1);
    expect(await page.evaluate(() => scrollY)).toBe(top);
  });

  test('a visit to a section of a page served for another path ends at the section', async ({ page }) => {
    await open(page, '/users/7#posts');
    await takenOver(page);
    await expect(page.locator('.pr-user')).toHaveText('User 7');
    await expect(page.locator('.pr-posts')).toBeInViewport();
    // Routes without a shell, whose target holds the other path's content until the page is there
    await open(page, ROUTES + '/nowhere#why');
    await expect(page.locator('.pa-missing')).toBeAttached();
    await expect(page.locator('.pa-why')).toBeInViewport();
  });

  test('a page served for another path is hidden until the app shows that path', async ({ page }) => {
    const release = await hold(page);
    // The server has no page for the route with a parameter and answers with index.html, the page of `/`
    await open(page, '/users/7');
    await expect(page.locator('.pr-title')).toBeAttached();
    await expect(page.locator('html')).toHaveCSS('visibility', 'hidden');
    release();
    await takenOver(page);
    await expect(page.locator('html')).toHaveCSS('visibility', 'visible');
    await expect(page.locator('.pr-user')).toHaveText('User 7');
    await expect(page.locator('.pr-title')).toHaveCount(0);
    await expect(page.locator('.pr-nav')).toHaveCount(1);
  });

  test('a path with a slash at its end is its own page', async ({ page }) => {
    const release = await hold(page);
    await open(page, '/about/');
    await expect(page.locator('.pr-about-title')).toBeVisible();
    release();
    await takenOver(page);
    await expect(page.locator('.pr-about-title')).toHaveCount(1);
  });

  test('an app without routes: its content is replaced as it mounts, between the page’s own', async ({ page }) => {
    const release = await hold(page);
    await open(page, SINGLE + '/');
    await expect(page.locator('.ps-add')).toHaveText('Count 0');
    await page.locator('.ps-name').fill('Ada');
    release();
    await takenOver(page);
    await expect(page.locator('.ps-add')).toHaveCount(1);
    await expect(page.locator('.ps-name-out')).toHaveText('Ada');
    await page.locator('.ps-add').click();
    await expect(page.locator('.ps-add')).toHaveText('Count 1');
    await expect(page.locator('#app ~ .ps-after')).toHaveText('After the app');
    await expect(page.locator('.ps-static')).toHaveCount(1);
  });

  test('a component with styles that its own file mounts has them, and its keyframes are its own', async ({ page }) => {
    await open(page, SINGLE + '/');
    await takenOver(page);
    await expect(page.locator('.ps-add')).toHaveCSS('color', 'rgb(16, 17, 18)');
    const animation = await page.locator('.ps-add').evaluate((el) => {
      const name = getComputedStyle(el).animationName;
      const defined = document.adoptedStyleSheets.some((sheet) =>
        [...sheet.cssRules].some((rule) => rule instanceof CSSKeyframesRule && rule.name === name),
      );
      return { name, defined };
    });
    expect(animation.name).toMatch(/.-ps-pulse$/);
    expect(animation.defined).toBe(true);
  });

  test('routes mounted alone: the page’s content stays until the first page is there', async ({ page }) => {
    const release = await hold(page);
    await open(page, ROUTES + '/');
    await expect(page.locator('.pa-title')).toHaveCSS('color', 'rgb(10, 11, 12)');
    await page.locator('.pa-name').fill('Ada');
    release();
    await takenOver(page);
    await expect(page.locator('.pa-title')).toHaveCount(1);
    await expect(page.locator('.pa-title')).toHaveCSS('color', 'rgb(10, 11, 12)');
    await expect(page.locator('.pa-name-out')).toHaveText('Ada');
    await expect(page.locator('.pa-static')).toHaveCount(1);
    await page.locator('.pa-to-later').click();
    await expect(page.locator('.pa-later-title')).toHaveCSS('color', 'rgb(13, 14, 15)');
  });

  test('an app taken out before its first page has loaded leaves nothing of the page behind', async ({ page }) => {
    const release = await hold(page, /\/later-[^/]*\.js$/);
    await open(page, ROUTES + '/later');
    await expect(page.locator('.pa-later-title')).toHaveText('Later');
    await expect.poll(() => page.evaluate(() => 'paApp' in window)).toBe(true);
    await expect(page.locator('style[data-thane-prerender]')).toHaveCount(1);
    await page.evaluate(() => (window as unknown as { paApp: { destroy: () => void } }).paApp.destroy());
    await takenOver(page);
    await expect(page.locator('.pa-later-title')).toHaveCount(0);
    release();
    await expect(page.locator('.pa-later-title')).toHaveCount(0);
  });
});
