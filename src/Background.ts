'use strict';

/**
 * Background Script for Universal Digital Assistant Browser Extension
 *
 * This service worker handles:
 * - User authentication: Chrome Identity API (LoginWithBrowser) or Keycloak authorization
 *   code + PKCE (LoginWithKeycloak, no client secret)
 * - Session management
 * - Communication between content scripts and web pages
 *
 * Architecture:
 * - This entry file: the listeners of the worker and the startup calls
 * - The parts in ./worker/, in import order (a later one may import an earlier one, never the
 *   reverse): environment (TEST or PROD), session, signIn, router (the messages). All work runs
 *   in the one queue of ./worker/queue, which only router fills
 * - Browser-specific logic: In this file, ./worker/ and ./browser-auth/
 * - Platform-agnostic logic: Imported from @udan/digital-assistant-sdk package
 *
 * The imported files run before the body of this one, so no file of ./worker/ does storage,
 * message or environment work while it loads: `updateBrowserPlugin(true)` comes first.
 */

import {
    updateActiveTabId,
    updateBrowserPlugin,
} from '@udan/digital-assistant-sdk';

import { anyBrowser } from './worker/environment';
import {
    onRuntimeMessage,
    onStorageChanged,
    startWorker,
} from './worker/router';

anyBrowser.runtime.onMessage.addListener(onRuntimeMessage);

/**
 * Storing the active tab id to fetch for further data.
 */
anyBrowser.tabs.onActivated.addListener(function (activeInfo: {
    tabId: number;
}) {
    updateActiveTabId(activeInfo.tabId);
});

anyBrowser.storage?.onChanged?.addListener(onStorageChanged);

updateBrowserPlugin(true);
startWorker();
