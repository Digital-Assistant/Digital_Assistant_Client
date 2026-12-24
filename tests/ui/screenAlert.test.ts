// UI behaviour test of the screen resolution banner on a real DOM (jsdom): a second call while the
// banner is on the page updates the message and adds no second banner.
import { installJsdomEnv } from '../helpers/jsdomEnv.ts';
installJsdomEnv();

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { showDisabledScreenAlert, SCREEN_ALERT_HOST_ID } =
    await import('../../src/util/screenAlert.ts');

const show = (message: string) =>
    showDisabledScreenAlert({ enablePluginForScreen: false, message });

test('a second call updates the message of the banner, whatever its style classes are', () => {
    window.sessionStorage.clear();
    assert.equal(show('First message'), true);

    const hosts = () =>
        document.querySelectorAll(`[id="${SCREEN_ALERT_HOST_ID}"]`);
    const banner = hosts()[0]!.shadowRoot!.querySelector('[role="alert"]')!;
    const text = () => banner.textContent ?? '';
    assert.match(text(), /First message/);

    // The lookup must not depend on the style classes.
    for (const element of banner.querySelectorAll('[class]')) {
        element.removeAttribute('class');
    }
    assert.equal(show('Second message'), true);

    assert.equal(hosts().length, 1);
    assert.match(text(), /Second message/);
    assert.doesNotMatch(text(), /First message/);
    assert.match(text(), /UDAN Assistant Disabled/);
    hosts()[0]!.remove();
});
