// Behaviour test of the mount point in `src/main.tsx`, loaded unchanged in the jsdom window:
// the host element is <udan-root> (a child of <html>), it holds #udan-react-root with an open
// shadow root, and the panel renders into the div that main.tsx creates for it (#udan-react-app-root).
import { register } from 'node:module';
import {
    registerUiLoaders,
    installJsdomEnv,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
register('./cssLoader.mjs', import.meta.url);
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent, assertSameElement } from '../helpers/domAssert.ts';

// main.tsx runs when it is imported: it builds the host, attaches the shadow root and renders once
// the runtime environment is known (at once here: the page has no extension marker).
const main = await import('../../src/main.tsx');
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 50));
await settle();

after(() => {
    assert.deepEqual(
        env.blockedRequests,
        [],
        'no fetch or XMLHttpRequest may leave the process',
    );
    env.teardown();
});

test('the host element is <udan-root>, a child of <html>', () => {
    const hosts = document.documentElement.querySelectorAll('udan-root');
    assert.equal(hosts.length, 1);
    assert.equal(hosts[0].tagName.toLowerCase(), 'udan-root');
    assertSameElement(hosts[0].parentElement, document.documentElement);
    assertAbsent(
        document.querySelector('udan'),
        'the old <udan> element is gone',
    );
});

test('#udan-react-root is found by id, is inside <udan-root>, and has an open shadow root', () => {
    const found = document.getElementById('udan-react-root');
    assert.ok(found, 'the id udan-react-root stays');
    assert.equal(found.parentElement?.tagName.toLowerCase(), 'udan-root');
    assert.ok(
        found.shadowRoot,
        'the shadow root is open (addToolTip.ts and the style loader read it)',
    );
    assert.equal(main.shadowHost, found);
    assert.ok(found.classList.contains('uda_exclude'));
});

test('the panel renders into reactDiv (#udan-react-app-root), the only element of the shadow root made for it', () => {
    const shadowRoot = document.getElementById('udan-react-root')!.shadowRoot!;
    const reactDiv = shadowRoot.getElementById('udan-react-app-root');
    assert.ok(reactDiv, 'reactDiv is in the shadow root');
    assertSameElement(reactDiv.parentNode, shadowRoot);
    assert.ok(reactDiv.childElementCount > 0, 'the panel is inside reactDiv');
    const outside = Array.from(shadowRoot.children).filter(
        (child) =>
            child !== reactDiv &&
            child.tagName !== 'STYLE' &&
            child.tagName !== 'LINK',
    );
    assert.deepEqual(
        outside.map((child) => child.tagName),
        [],
        'nothing of the panel is rendered next to reactDiv',
    );
});
