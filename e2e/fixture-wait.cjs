/* eslint-disable @typescript-eslint/no-require-imports -- Standalone fixture runner. */
// Shared wait for standalone visual fixtures.
//
// A blank fixture in CI previously surfaced only as a bare locator timeout:
// page errors and console output were collected (or not) but never printed,
// so there was nothing to debug from the log. This helper records browser
// diagnostics from the moment it is attached, retries once with a reload
// (a transient blank first paint should not fail the whole matrix), and on
// a second timeout fails with the recorded errors and the rendered DOM.
const attached = new WeakSet();

function attachDiagnostics(page) {
  if (attached.has(page)) return page.__fixtureDiagnostics;
  attached.add(page);
  const events = [];
  page.__fixtureDiagnostics = events;
  const push = (kind, detail) => {
    if (events.length < 100) events.push(kind + ': ' + detail);
  };
  page.on('pageerror', (error) => push('pageerror', error && error.stack ? error.stack : String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      push('console.' + message.type(), message.text());
    }
  });
  page.on('requestfailed', (request) => {
    push('requestfailed', request.url() + ' ' + (request.failure() ? request.failure().errorText : ''));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) push('response', response.status() + ' ' + response.url());
  });
  return events;
}

async function describe(page, events) {
  let dom = '<unavailable>';
  try {
    dom = await page.evaluate(() => document.documentElement.outerHTML.slice(0, 4000));
  } catch (error) {
    dom = '<evaluate failed: ' + String(error) + '>';
  }
  return [
    'url: ' + page.url(),
    'browser events (' + events.length + '):',
    ...(events.length ? events : ['<none recorded>']),
    'documentElement (first 4000 chars):',
    dom,
  ].join('\n');
}

async function waitForFixture(page, selector, label) {
  const events = attachDiagnostics(page);
  try {
    await page.locator(selector).waitFor({ timeout: 20000 });
    return;
  } catch (firstError) {
    console.error(
      '[fixture-wait] ' + label + ' did not render ' + selector + ' within 20s; diagnostics before reload:\n' +
        (await describe(page, events)),
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    try {
      await page.locator(selector).waitFor({ timeout: 30000 });
      console.error('[fixture-wait] ' + label + ' rendered ' + selector + ' after one reload.');
    } catch (secondError) {
      throw new Error(
        label + ' fixture stayed blank: ' + selector + ' never appeared (also after reload).\n' +
          (await describe(page, events)) +
          '\nfirst timeout: ' + String(firstError) +
          '\nsecond timeout: ' + String(secondError),
      );
    }
  }
}

module.exports = { attachDiagnostics, waitForFixture };
