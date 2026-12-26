import { expect, test } from '@playwright/test';

// ─────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────

const goto = async (page: any, path = '/') => {
  await page.goto(path);
  await expect(page.getByTestId('shell-header')).toBeVisible();
};

// ─────────────────────────────────────────────────────────────
//  1. Basic Rendering
// ─────────────────────────────────────────────────────────────

test.describe('1. Basic Rendering', () => {
  test('shell renders with header, nav, outlet, and footer', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('app-title')).toHaveText('Router E2E App');
    await expect(page.getByTestId('nav')).toBeVisible();
    await expect(page.getByTestId('shell-footer')).toHaveText('Footer');
  });

  test('home page renders on initial load at /', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('page-title')).toHaveText('Home');
    await expect(page.getByTestId('current-path')).toHaveText('/');
  });

  test('about page renders when navigating to /about', async ({ page }) => {
    await goto(page, '/about');
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('page-title')).toHaveText('About');
    await expect(page.getByTestId('about-text')).toHaveText('This is the about page.');
  });

  test('document title is set from route config', async ({ page }) => {
    await goto(page, '/');
    await expect(page).toHaveTitle('Home');

    await goto(page, '/about');
    await expect(page).toHaveTitle('About');
  });
});

// ─────────────────────────────────────────────────────────────
//  2. Client-Side Navigation
// ─────────────────────────────────────────────────────────────

test.describe('2. Client-Side Navigation', () => {
  test('markActiveLinks: the links to the current path have aria-current="page", and only they', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-about')).not.toHaveAttribute('aria-current', 'page');
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('nav-about')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-home')).not.toHaveAttribute('aria-current', 'page');
    // A link written as the page's folder, as a host serves a prerendered page, is a link to that page
    await expect(page.getByTestId('nav-slash-about')).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(page.getByTestId('nav-slash-about')).not.toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page');
  });

  test('clicking nav links navigates without full page reload', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('nav-home')).toHaveClass(/active/);

    // Navigate to About via nav link
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('home-page')).toHaveCount(0);
    await expect(page.getByTestId('current-path')).toHaveText('/about');
    await expect(page.getByTestId('nav-about')).toHaveClass(/active/);

    // Navigate to Home via nav link
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('about-page')).toHaveCount(0);
    await expect(page.getByTestId('current-path')).toHaveText('/');
  });

  test('shell persists during client-side navigation', async ({ page }) => {
    await goto(page, '/');
    const headerHandle = await page.getByTestId('shell-header').elementHandle();
    expect(headerHandle).toBeTruthy();

    // Navigate to about
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();

    // Verify shell header is the same DOM node (not re-rendered)
    const headerAfter = await page.getByTestId('shell-header').elementHandle();
    const sameNode = await headerHandle!.evaluate((node, other) => node === other, headerAfter);
    expect(sameNode).toBe(true);
  });

  test('navigate to user page and back', async ({ page }) => {
    await goto(page, '/');
    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();

    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();
  });

  test('browser back/forward works', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('home-page')).toBeVisible();

    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('current-path')).toHaveText('/');

    await page.goForward();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('current-path')).toHaveText('/about');
  });

  test('scroll restoration resets on navigate and restores on browser back', async ({ page }) => {
    await goto(page, '/');

    await page.evaluate(() => {
      window.scrollTo(0, 1400);
    });
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(1000);

    // Use programmatic navigation here so the test does not auto-scroll the
    // top nav link into view before clicking, which would overwrite the saved
    // scroll position with 0 just before navigate() runs.
    await page.evaluate(`window.navigate('/about')`);
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeLessThan(50);

    // The router resets the scroll position as it mounts the route; scroll inside the poll so
    // the check does not depend on when that happened.
    await expect
      .poll(() =>
        page.evaluate(() => {
          window.scrollTo(0, 900);
          return Math.round(window.scrollY);
        }),
      )
      .toBeGreaterThan(700);

    await page.goBack();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(1000);
  });
});

// ─────────────────────────────────────────────────────────────
//  3. Route Parameters
// ─────────────────────────────────────────────────────────────

test.describe('3. Route Parameters', () => {
  test('route param :id is extracted and displayed', async ({ page }) => {
    await goto(page, '/users/42');
    await expect(page.getByTestId('user-page')).toBeVisible();
    await expect(page.getByTestId('user-id')).toHaveText('42');
  });

  test('navigating to different user IDs updates the param', async ({ page }) => {
    await goto(page, '/users/42');
    await expect(page.getByTestId('user-id')).toHaveText('42');

    // Navigate to a different user via programmatic navigate
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();

    await goto(page, '/users/99');
    await expect(page.getByTestId('user-id')).toHaveText('99');
  });

  test('string param values work', async ({ page }) => {
    await goto(page, '/users/alice');
    await expect(page.getByTestId('user-id')).toHaveText('alice');
  });

  test('href() and navigate(pattern, params) fill in the parameter, encoded; the page reads it decoded', async ({
    page,
  }) => {
    await goto(page, '/');
    await expect(page.getByTestId('nav-user-params')).toHaveAttribute('href', '/users/ada%20lovelace');
    await page.getByTestId('nav-user-params').click();
    await expect(page.getByTestId('user-id')).toHaveText('ada lovelace');
    expect(new URL(page.url()).pathname).toBe('/users/ada%20lovelace');
  });
});

// ─────────────────────────────────────────────────────────────
//  4. 404 / Not Found
// ─────────────────────────────────────────────────────────────

test.describe('3a. Links', () => {
  test('a plain <a href> to a route navigates in the app, without loading the page again', async ({ page }) => {
    await goto(page, '/');
    await page.evaluate(() => ((window as any).__stillHere = true));
    await page.getByTestId('nav-plain-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/about');
    expect(await page.evaluate(() => (window as any).__stillHere)).toBe(true);
  });

  test('a link to a path no route has, such as a file, is left to the browser', async ({ page }) => {
    await goto(page, '/');
    await page.evaluate(() => ((window as any).__stillHere = true));
    await page.getByTestId('nav-file').click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/robots.txt');
    // The browser loaded the address itself: the page's window is a new one
    await expect.poll(() => page.evaluate(() => (window as any).__stillHere ?? false)).toBe(false);
  });
});

test.describe('3b. Redirects and guards', () => {
  test('redirectTo replaces the entry: the target loads, and back skips the redirected path', async ({ page }) => {
    await goto(page, '/');
    await page.evaluate(`window.navigate('/old-about')`);
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/about');
    await page.goBack();
    await expect(page.getByTestId('home-page')).toBeVisible();
  });

  test('a redirect function gets the route parameters; a direct load redirects too', async ({ page }) => {
    await goto(page, '/members/7');
    await expect(page.getByTestId('user-id')).toHaveText('7');
    expect(new URL(page.url()).pathname).toBe('/users/7');
  });

  test('a guard that returns a path sends the user there; one that returns true enters', async ({ page }) => {
    await goto(page, '/private');
    await expect(page.getByTestId('home-page')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    await page.evaluate(`window.navigate('/private?key=open')`);
    await expect(page.getByTestId('about-page')).toBeVisible();
  });
});

test.describe('4. Not Found', () => {
  test('unknown path renders the not-found page', async ({ page }) => {
    await goto(page, '/nonexistent');
    await expect(page.getByTestId('not-found-page')).toBeVisible();
    await expect(page.getByTestId('not-found-text')).toHaveText('The page you requested does not exist.');
  });

  test('deeply nested unknown path renders not-found', async ({ page }) => {
    await goto(page, '/a/b/c/d');
    await expect(page.getByTestId('not-found-page')).toBeVisible();
  });

  test('document title is set for not-found route', async ({ page }) => {
    await goto(page, '/xyz');
    await expect(page).toHaveTitle('404 — Not Found');
  });
});

// ─────────────────────────────────────────────────────────────
//  5. Shared State Between Pages
// ─────────────────────────────────────────────────────────────

test.describe('5. Shared State', () => {
  test('visit count increments across navigations', async ({ page }) => {
    await goto(page, '/');
    // After home loads: visitCount = 1
    await expect(page.getByTestId('home-visit-count')).toHaveText('1');

    // Navigate to about: visitCount = 2
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('about-visit-count')).toHaveText('2');

    // Navigate to user: visitCount = 3
    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();
    await expect(page.getByTestId('user-visit-count')).toHaveText('3');

    // Back to home: visitCount = 4
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('home-visit-count')).toHaveText('4');
  });

  test('shared message persists across navigations', async ({ page }) => {
    await goto(page, '/');
    // Initial state
    await expect(page.getByTestId('shell-message')).toHaveText('initial');

    // Set message from home page
    await page.getByTestId('home-set-message').click();
    await expect(page.getByTestId('shell-message')).toHaveText('hello from home');

    // Navigate to about — message should persist in shell
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('shell-message')).toHaveText('hello from home');
    await expect(page.getByTestId('about-shared-message')).toHaveText('hello from home');

    // Set message from about page
    await page.getByTestId('about-set-message').click();
    await expect(page.getByTestId('shell-message')).toHaveText('hello from about');

    // Navigate back to home — message should still reflect last change
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('shell-message')).toHaveText('hello from about');
  });

  test('shell displays live visit count from shared signal', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('shell-visit-count')).toHaveText('1');

    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('shell-visit-count')).toHaveText('2');
  });
});

// ─────────────────────────────────────────────────────────────
//  6. Page-Local State
// ─────────────────────────────────────────────────────────────

test.describe('6. Page-Local State', () => {
  test('page-local state resets on navigation (fresh component instance)', async ({ page }) => {
    await goto(page, '/');
    await expect(page.getByTestId('home-local-count')).toHaveText('0');

    // Increment local count
    await page.getByTestId('home-increment').click();
    await page.getByTestId('home-increment').click();
    await expect(page.getByTestId('home-local-count')).toHaveText('2');

    // Navigate away and back
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();

    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();

    // Local state should be reset to 0 (fresh component instance)
    await expect(page.getByTestId('home-local-count')).toHaveText('0');
  });
});

// ─────────────────────────────────────────────────────────────
//  7. Direct URL Access (SPA Fallback)
// ─────────────────────────────────────────────────────────────

test.describe('7. Direct URL Access', () => {
  test('direct navigation to /about loads correctly', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByTestId('shell-header')).toBeVisible();
    await expect(page.getByTestId('about-page')).toBeVisible();
  });

  test('direct navigation to /users/123 loads correctly', async ({ page }) => {
    await page.goto('/users/123');
    await expect(page.getByTestId('shell-header')).toBeVisible();
    await expect(page.getByTestId('user-page')).toBeVisible();
    await expect(page.getByTestId('user-id')).toHaveText('123');
  });

  test('direct navigation to unknown path shows 404', async ({ page }) => {
    await page.goto('/does-not-exist');
    await expect(page.getByTestId('shell-header')).toBeVisible();
    await expect(page.getByTestId('not-found-page')).toBeVisible();
  });
});

// ─────────────────────────────────────────────────────────────
//  8. Hash Stability (Code Splitting)
// ─────────────────────────────────────────────────────────────

test.describe('9. Query Changes', () => {
  test('a navigation that changes only the query mounts the route again', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('nav-user-tab-a').click();
    await expect(page.getByTestId('user-id')).toHaveText('42');
    await expect(page.getByTestId('user-tab')).toHaveText('a');
    await expect(page.getByTestId('current-path')).toHaveText('/users/42');
    const visitsAtA = Number(await page.getByTestId('user-visit-count').textContent());

    // Same path, different query: a fresh instance reads the new searchParams
    await page.getByTestId('nav-user-tab-b').click();
    await expect(page.getByTestId('user-tab')).toHaveText('b');
    await expect(page).toHaveURL(/\/users\/42\?tab=b$/);
    await expect(page.getByTestId('user-visit-count')).toHaveText(String(visitsAtA + 1));

    // Navigating to the current URL again does nothing
    await page.getByTestId('nav-user-tab-b').click();
    await expect(page.getByTestId('user-visit-count')).toHaveText(String(visitsAtA + 1));

    // Browser back restores the previous query
    await page.goBack();
    await expect(page.getByTestId('user-tab')).toHaveText('a');
    await expect(page).toHaveURL(/\/users\/42\?tab=a$/);
  });

  test('a page that replaces its own query is at the address it shows', async ({ page }) => {
    await page.goto('/users/42?tab=a');
    const visits = page.getByTestId('user-visit-count');
    await expect(visits).toHaveText('1');
    /** What a page does that keeps its filter in the address and stays on screen */
    const replaceQuery = (tab: string) =>
      page.evaluate((to) => history.replaceState(history.state, '', `/users/42?tab=${to}`), tab);

    // A link to a section of the page, and back from it: the page stays
    await replaceQuery('c');
    await page.evaluate(() => {
      const link = document.createElement('a');
      // (The app's index.html has a `<base>`, which a bare `#section` would follow to `/`)
      link.href = `${location.pathname}${location.search}#section`;
      link.textContent = 'Section';
      document.querySelector('[data-testid="user-page"]')!.append(link);
    });
    await page.getByText('Section').click();
    await expect(page).toHaveURL(/\?tab=c#section$/);
    await page.goBack();
    await expect(page).toHaveURL(/\?tab=c$/);
    await expect(visits).toHaveText('1');

    // A link to the address the page was mounted at is another address now: it mounts the page again
    await page.getByTestId('nav-user-tab-a').click();
    await expect(visits).toHaveText('2');
    await expect(page.getByTestId('user-tab')).toHaveText('a');

    // And back from there gives the query the page had
    await page.goBack();
    await expect(page.getByTestId('user-tab')).toHaveText('c');
  });

  test('a jump back over two entries to the address the page was mounted at mounts it again', async ({ page }) => {
    const visits = page.getByTestId('user-visit-count');
    await page.goto('/users/42?tab=a');
    await expect(visits).toHaveText('1');
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('page-title')).toHaveText('About');
    await page.getByTestId('nav-user-tab-a').click();
    await expect(visits).toHaveText('3'); // About has counted too

    // The page writes its own query, and the reader goes back past it: the first entry has the address without it
    await page.evaluate(() => history.replaceState(history.state, '', '/users/42?tab=c'));
    await page.evaluate(() => history.go(-2));
    await expect(page).toHaveURL(/\?tab=a$/);
    await expect(visits).toHaveText('4');
  });
});

test.describe('A First Visit to a Section', () => {
  test('ends at the section, also when its page arrives after the document has loaded', async ({ page }) => {
    // The browser looks for the section while the document loads, and this page is not there yet
    await page.route(/\/about-[^/]*\.js$/, async (route: any) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    await page.goto('/about#end');
    await expect(page.getByTestId('about-end')).toBeInViewport();

    // A reload keeps the place the reader had, and not the section's
    await page.evaluate(() => window.scrollTo(0, 100));
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId('page-title')).toHaveText('About');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(100);
  });
});

test.describe('8. Code Splitting', () => {
  test('lazy page components are loaded as separate chunks while eager routes stay in the main bundle', async ({
    page,
  }) => {
    // Load home page and track network requests
    const jsRequests: string[] = [];
    page.on('request', (req: any) => {
      if (req.url().endsWith('.js')) {
        jsRequests.push(new URL(req.url()).pathname);
      }
    });

    await goto(page, '/');
    // Wait for page to fully load
    await expect(page.getByTestId('home-page')).toBeVisible();

    // Home is eager, so the initial route should not require an extra lazy page chunk.
    const initialJsCount = jsRequests.length;
    expect(initialJsCount).toBeGreaterThanOrEqual(1);

    // Navigate to about — should trigger loading of another chunk
    const beforeAbout = jsRequests.length;
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();

    // A new JS file should have been fetched for the about page chunk
    expect(jsRequests.length).toBeGreaterThan(beforeAbout);
  });
});

// ─────────────────────────────────────────────────────────────
//  10. Route Swap
// ─────────────────────────────────────────────────────────────

test.describe('10. Route Swap', () => {
  /** Hold back the lazy chunk of a page, as a slow network would. */
  const delayChunk = async (page: any, name: string, ms: number) => {
    await page.route(new RegExp(`/${name}-[^/]*\\.js$`), async (route: any) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue();
    });
  };

  /** Record, for every painted frame, which page is in the outlet and where the window is scrolled. */
  const recordFrames = async (page: any) => {
    await page.evaluate(() => {
      const frames: Array<{ page: string | null; scrollY: number }> = [];
      (window as any).__frames = frames;
      const tick = () => {
        const outlet = document.querySelector('router-outlet');
        const current = outlet?.querySelector('[data-testid$="-page"]')?.getAttribute('data-testid') ?? null;
        frames.push({ page: current, scrollY: Math.round(window.scrollY) });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  };
  const readFrames = (page: any): Promise<Array<{ page: string | null; scrollY: number }>> =>
    page.evaluate(() => (window as any).__frames);

  test('the current page stays on screen until a lazy page has loaded', async ({ page }) => {
    await delayChunk(page, 'about', 500);
    await goto(page, '/');
    await page.evaluate(() => window.scrollTo(0, 1200));
    await recordFrames(page);

    await page.evaluate(`window.navigate('/about')`);
    // the URL and currentPath change at once; the page follows when its chunk arrives
    await expect(page.getByTestId('current-path')).toHaveText('/about');
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('about-page')).toBeVisible();

    const frames = await readFrames(page);
    expect(frames.length).toBeGreaterThan(10);
    // never a frame with an empty outlet
    expect(frames.filter((frame) => frame.page === null)).toEqual([]);
    // and the new page is never painted at the previous page's scroll offset
    expect(frames.filter((frame) => frame.page === 'about-page' && frame.scrollY > 0)).toEqual([]);
  });

  test('a page that is already loaded replaces the current one without an empty frame', async ({ page }) => {
    await goto(page, '/');
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await recordFrames(page);

    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();

    const frames = await readFrames(page);
    expect(frames.filter((frame) => frame.page === null)).toEqual([]);
  });

  test('a navigation that is overtaken by a newer one never mounts', async ({ page }) => {
    await delayChunk(page, 'about', 700);
    await goto(page, '/');

    await page.getByTestId('nav-about').click();
    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();

    // let the overtaken chunk arrive
    await page.waitForTimeout(1000);
    await expect(page.getByTestId('user-page')).toBeVisible();
    await expect(page.getByTestId('about-page')).toHaveCount(0);
    await expect(page.locator('router-outlet [data-testid$="-page"]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/users\/42$/);
    await expect(page).toHaveTitle('User');
  });

  test('returning to the page on screen while another loads cancels the load and keeps the page', async ({ page }) => {
    await delayChunk(page, 'about', 700);
    await goto(page, '/');
    await page.getByTestId('home-increment').click();
    await expect(page.getByTestId('home-local-count')).toHaveText('1');

    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('current-path')).toHaveText('/about');
    await page.goBack();
    await expect(page.getByTestId('current-path')).toHaveText('/');

    await page.waitForTimeout(1000);
    await expect(page.getByTestId('about-page')).toHaveCount(0);
    // the same instance: its local state survived
    await expect(page.getByTestId('home-local-count')).toHaveText('1');
    await expect(page).toHaveTitle('Home');
  });

  test('scrolling while the next page loads does not become that page’s saved position', async ({ page }) => {
    await delayChunk(page, 'about', 600);
    await goto(page, '/');

    await page.evaluate(`window.navigate('/about')`);
    await page.evaluate(() => window.scrollTo(0, 800));
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);

    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  });

  test('a page whose chunk fails to load shows the error route, given the error, and the router stays usable', async ({
    page,
  }) => {
    await page.route(/\/about-[^/]*\.js$/, (route: any) => route.abort());
    await goto(page, '/');

    // The home page stays on screen until the load has failed, then the error route replaces it
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('error-page')).toBeVisible();
    await expect(page.getByTestId('home-page')).toHaveCount(0);
    await expect(page.getByTestId('error-message')).not.toBeEmpty();
    await expect(page).toHaveTitle('Error');

    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();
  });
});

// ─────────────────────────────────────────────────────────────
//  10b. What Shows Meanwhile
// ─────────────────────────────────────────────────────────────

test.describe('10b. What Shows Meanwhile', () => {
  /** Hold every note back until the test opens the gate */
  const holdNotes = async (page: any): Promise<() => void> => {
    let open!: () => void;
    const after = new Promise<void>((resolve) => (open = resolve));
    await page.route('**/api/notes/*', async (route: any) => {
      const id = route.request().url().split('/').at(-1);
      await after;
      await route.fulfill({ json: { title: `Note ${id}`, lines: ['one'] } }).catch(() => {});
    });
    return open;
  };
  const shown = 'router-loading';

  test('a page that is there within the delay shows nothing meanwhile', async ({ page }) => {
    await goto(page, '/');
    await page.evaluate(() => {
      (window as any).__shown = 0;
      new MutationObserver(() => {
        if (document.querySelector('router-loading')) (window as any).__shown++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByTestId('nav-user').click();
    await expect(page.getByTestId('user-page')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__shown)).toBe(0);
  });

  test('a slow page shows a bar along the top, over the page on screen, until it is there', async ({ page }) => {
    const open = await holdNotes(page);
    await goto(page, '/');
    await page.getByTestId('nav-note').click();
    const bar = page.getByRole('progressbar', { name: 'Loading' });
    await expect(bar).toBeVisible();
    await expect(page.getByTestId('home-page')).toBeVisible();
    // The colour of the text, on the first pixels of the screen
    expect(
      await bar.evaluate((el: HTMLElement) => {
        const { position, height, backgroundColor } = getComputedStyle(el);
        const top = document.elementFromPoint(1, 1) === el;
        return { position, height, top, ownColor: backgroundColor === getComputedStyle(document.body).color };
      }),
    ).toEqual({ position: 'fixed', height: '3px', top: true, ownColor: true });
    // It takes no room, and no click that is not on it
    await page.getByTestId('home-increment').click();
    await expect(page.getByTestId('home-local-count')).toHaveText('1');
    open();
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    await expect(page.locator(shown)).toHaveCount(0);
  });

  test('the bar has the colour, the height, the name and the delay the route table gives it', async ({ page }) => {
    await holdNotes(page);
    await goto(page, '/?loading=bar');
    await page.getByTestId('nav-note').click();
    const bar = page.getByRole('progressbar', { name: 'Een oomblik' });
    await expect(bar).toHaveCSS('background-color', 'rgb(255, 99, 71)');
    await expect(bar).toHaveCSS('height', '6px');
  });

  test("a loading page of the app's own is told which route is on its way, and covers what its CSS says", async ({
    page,
  }) => {
    const open = await holdNotes(page);
    await goto(page, '/?loading=page');
    await page.getByTestId('nav-note').click();
    await expect(page.getByTestId('loading-page')).toHaveText('Loading /notes/:id 1 at /notes/1');
    await expect(page.getByTestId('loading-note')).toBeVisible();
    await expect(page.getByTestId('home-page')).toBeVisible();
    const box = await page.locator(shown).boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, ...page.viewportSize() });
    open();
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    await expect(page.locator(shown)).toHaveCount(0);
  });

  test('going back while it shows finds the page as it was left: its state, its fields and its scroll', async ({
    page,
  }) => {
    const open = await holdNotes(page);
    await goto(page, '/?loading=page');
    await page.getByTestId('home-increment').click();
    await page.evaluate(() => {
      const field = document.querySelector('[data-testid="home-page"]')!.appendChild(document.createElement('input'));
      field.id = 'typed';
      window.scrollTo(0, 300);
    });
    await page.locator('#typed').evaluate((field: HTMLInputElement) => (field.value = 'half a sentence'));
    await page.waitForTimeout(200);
    const scrolled = await page.evaluate(() => Math.round(window.scrollY));
    expect(scrolled).toBeGreaterThan(0);
    await page.getByTestId('nav-note').evaluate((link: HTMLElement) => link.click());
    await expect(page.getByTestId('loading-page')).toBeVisible();
    await page.goBack();
    await expect(page.locator(shown)).toHaveCount(0);
    await expect(page.getByTestId('home-local-count')).toHaveText('1');
    await expect(page.locator('#typed')).toHaveValue('half a sentence');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(scrolled);
    open();
    await page.waitForTimeout(200);
    await expect(page.getByTestId('home-page')).toBeVisible();
  });

  test('a newer navigation while it shows is what it says from then on', async ({ page }) => {
    const open = await holdNotes(page);
    await goto(page, '/?loading=page');
    await page.evaluate(`window.navigate('/notes/1')`);
    await expect(page.getByTestId('loading-page')).toContainText('at /notes/1');
    await page.evaluate(`window.navigate('/notes/2')`);
    await expect(page.getByTestId('loading-page')).toHaveText('Loading /notes/:id 2 at /notes/2');
    await expect(page.locator(shown)).toHaveCount(1);
    open();
    await expect(page.getByTestId('page-title')).toHaveText('Note 2');
    await expect(page.locator(shown)).toHaveCount(0);
  });

  test("a first visit shows it under the shell, for a page's code as for its data, with the title of its route", async ({
    page,
  }) => {
    let open!: () => void;
    const after = new Promise<void>((resolve) => (open = resolve));
    await page.route(/\/about-[^/]*\.js$/, async (route: any) => {
      await after;
      await route.continue();
    });
    // Not until the page has loaded: a browser may count the file of the route to it
    await page.goto('/about?loading=page', { waitUntil: 'commit' });
    await expect(page.getByTestId('loading-page')).toContainText('Loading About');
    open();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.locator(shown)).toHaveCount(0);
  });

  test('a page that fails takes it away as the error route shows', async ({ page }) => {
    await page.route('**/api/notes/*', async (route: any) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await route.fulfill({ status: 500, json: {} }).catch(() => {});
    });
    await goto(page, '/');
    await page.getByTestId('nav-note').click();
    await expect(page.locator(shown)).toHaveCount(1);
    await expect(page.getByTestId('error-page')).toBeVisible();
    await expect(page.locator(shown)).toHaveCount(0);
  });
});

// ─────────────────────────────────────────────────────────────
//  11. Route Transitions
// ─────────────────────────────────────────────────────────────

test.describe('10a. Pages That Load Their Data', () => {
  type Answer = { status?: number; after?: Promise<void> };

  /** Answer `/api/notes/<id>` as a server would, each note once its `after` is done. The ids asked for are listed. */
  const serveNotes = async (page: any, answers: Record<string, Answer> = {}): Promise<string[]> => {
    const asked: string[] = [];
    await page.route('**/api/notes/*', async (route: any) => {
      const id = route.request().url().split('/').at(-1);
      asked.push(id);
      const { status = 200, after } = answers[id] ?? {};
      await after;
      await route
        .fulfill({ status, json: status === 200 ? { title: `Note ${id}`, lines: ['one', 'two'] } : {} })
        // The page has gone elsewhere, and its request with it
        .catch(() => {});
    });
    return asked;
  };
  const gate = () => {
    let open!: () => void;
    const after = new Promise<void>((resolve) => (open = resolve));
    return { after, open };
  };

  test('a first visit shows the page with its data, its title and the section in the address', async ({ page }) => {
    const { after, open } = gate();
    await serveNotes(page, { 1: { after } });
    await goto(page, '/notes/1#end');
    await expect(page.getByTestId('current-path')).toHaveText('/notes/1');
    await expect(page.getByTestId('note-page')).toHaveCount(0);
    open();
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    await expect(page.getByTestId('note-id')).toHaveText('1');
    await expect(page.getByTestId('note-line')).toHaveText(['one', 'two']);
    await expect(page).toHaveTitle('Note 1');
    await expect(page.getByTestId('note-end')).toBeInViewport();
  });

  test('the page on screen stays until the data is there, and back restores the scroll', async ({ page }) => {
    const { after, open } = gate();
    const asked = await serveNotes(page, { 2: { after } });
    await goto(page, '/notes/1');
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(200);
    await page.getByTestId('note-next').evaluate((link: HTMLElement) => link.click());
    await expect.poll(() => asked).toEqual(['1', '2']);
    await expect(page.getByTestId('current-path')).toHaveText('/notes/2');
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    open();
    await expect(page.getByTestId('page-title')).toHaveText('Note 2');
    await expect(page).toHaveTitle('Note 2');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.goBack();
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(900);
    expect(asked).toEqual(['1', '2', '1']);
  });

  test('a load that finds nothing shows the notFound route, and one that throws the error route', async ({ page }) => {
    await serveNotes(page, { 7: { status: 404 }, 8: { status: 500 } });
    await goto(page, '/notes/7');
    await expect(page.getByTestId('not-found-page')).toBeVisible();
    await expect(page).toHaveTitle('404 — Not Found');
    await expect(page).toHaveURL(/\/notes\/7$/);
    await goto(page, '/notes/8');
    await expect(page.getByTestId('error-message')).toHaveText('Note 8: 500');
    await page.getByTestId('nav-note').click();
    await expect(page.getByTestId('page-title')).toHaveText('Note 1');
  });

  test('a load that a newer navigation overtakes is aborted, and its page never shows', async ({ page }) => {
    const { after, open } = gate();
    const asked = await serveNotes(page, { 1: { after } });
    const errors: string[] = [];
    page.on('console', (message: any) => message.type() === 'error' && errors.push(message.text()));
    await goto(page, '/');
    const failed = page.waitForEvent('requestfailed');
    await page.getByTestId('nav-note').click();
    await expect.poll(() => asked).toEqual(['1']);
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect((await failed).url()).toMatch(/\/api\/notes\/1$/);
    open();
    await page.waitForTimeout(200);
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('11. Route Transitions', () => {
  type Seen = {
    /** The page title before the browser was asked for the transition, and once its update was done */
    before: string | null;
    updated: string | null;
    /** The transition's pseudo-elements that were seen animating */
    animated: string[];
    finished: boolean;
  };

  /**
   * Records each view transition the page starts, where the browser has them. It leaves the transition's `ready`
   * promise alone: when the browser skips a transition it rejects that promise, and the router is the one that
   * has to take the rejection.
   */
  const watchTransitions = (page: any) =>
    page.addInitScript(() => {
      const seen: Seen[] = [];
      (window as any).__transitions = seen;
      if (!('startViewTransition' in document)) return;
      const title = () => document.querySelector('[data-testid="page-title"]')?.textContent ?? null;
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = ((update: () => void) => {
        const record: Seen = { before: title(), updated: null, animated: [], finished: false };
        seen.push(record);
        const transition = start(update);
        const animated = new Set<string>();
        const look = () => {
          for (const animation of document.getAnimations()) {
            const pseudo = (animation.effect as KeyframeEffect | null)?.pseudoElement ?? '';
            if (pseudo.startsWith('::view-transition')) animated.add(pseudo);
          }
          record.animated = [...animated];
          if (!record.finished) requestAnimationFrame(look);
        };
        void transition.updateCallbackDone.then(() => {
          record.updated = title();
          requestAnimationFrame(look);
        });
        void transition.finished.then(() => (record.finished = true));
        return transition;
      }) as typeof document.startViewTransition;
    });
  const transitions = (page: any): Promise<Seen[]> => page.evaluate(() => (window as any).__transitions);

  /** Page errors (an unhandled rejection is one) and console errors */
  const collectErrors = (page: any): string[] => {
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    page.on('console', (message: any) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    return errors;
  };

  test('a navigation is a view transition: the pages are swapped in its update, and the page animates', async ({
    page,
  }) => {
    await watchTransitions(page);
    const errors = collectErrors(page);
    await goto(page, '/?transitions');
    test.skip(!(await page.evaluate(() => 'startViewTransition' in document)), 'this browser has no view transitions');
    // The first page of a visit has nothing to change from
    expect(await transitions(page)).toEqual([]);

    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect.poll(async () => (await transitions(page))[0]?.finished).toBe(true);
    const [seen, ...more] = await transitions(page);
    expect(more).toEqual([]);
    expect(seen).toMatchObject({ before: 'Home', updated: 'About' });
    // The page as a whole fades, and the title both pages have (view-transition-name: page-title) moves
    expect(seen!.animated).toContain('::view-transition-old(root)');
    expect(seen!.animated).toContain('::view-transition-new(root)');
    expect(seen!.animated).toContain('::view-transition-group(page-title)');
    await expect(page).toHaveTitle('About');
    await expect(page.getByTestId('current-path')).toHaveText('/about');

    // Back is a transition too
    await page.goBack();
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect.poll(async () => (await transitions(page))[1]?.finished).toBe(true);
    expect((await transitions(page))[1]).toMatchObject({ before: 'About', updated: 'Home' });
    expect(errors).toEqual([]);
  });

  test('a navigation made while a transition waits takes its place, and nothing is reported', async ({
    browserName,
    page,
  }) => {
    // Playwright's WebKit for Windows ends its page process ("Target crashed") in the transition from the user
    // page, 4 times in 5; from the home page it does not, and WebKit on Linux passes this test
    test.skip(browserName === 'webkit' && process.platform === 'win32', 'WebKit for Windows crashes in it');
    await watchTransitions(page);
    const errors = collectErrors(page);
    // Both pages of the test are loaded first, so that each navigation asks for its transition at once
    await goto(page, '/users/42?transitions');
    test.skip(!(await page.evaluate(() => 'startViewTransition' in document)), 'this browser has no view transitions');
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect.poll(async () => (await transitions(page))[0]?.finished).toBe(true);

    // The second navigation is made before the browser has drawn a frame for the first: the browser skips the
    // first transition, and rejects its ready promise
    await page.evaluate(async () => {
      const navigate = (window as unknown as { navigate: (path: string) => void }).navigate;
      const asked = () => ((window as any).__transitions as unknown[]).length;
      navigate('/');
      for (let turn = 0; turn < 50 && asked() < 2; turn++) await Promise.resolve();
      navigate('/users/42');
    });
    await expect(page.getByTestId('user-page')).toBeVisible();
    await expect(page.getByTestId('current-path')).toHaveText('/users/42');
    await expect.poll(async () => (await transitions(page)).at(-1)?.finished).toBe(true);
    const seen = await transitions(page);
    expect(seen).toHaveLength(3);
    expect(seen[2]).toMatchObject({ updated: 'User Profile' });
    await expect(page.getByTestId('home-page')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('in a browser without view transitions the pages are swapped at once', async ({ page }) => {
    await page.addInitScript(() => {
      delete (Document.prototype as { startViewTransition?: unknown }).startViewTransition;
    });
    const errors = collectErrors(page);
    await goto(page, '/?transitions');
    expect(await page.evaluate(() => 'startViewTransition' in document)).toBe(false);
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page).toHaveTitle('About');
    await page.goBack();
    await expect(page.getByTestId('home-page')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('an app that does not ask for transitions starts none', async ({ page }) => {
    await watchTransitions(page);
    await goto(page, '/');
    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('about-page')).toBeVisible();
    expect(await transitions(page)).toEqual([]);
  });
});
