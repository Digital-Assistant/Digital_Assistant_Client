// Shared browser/chrome & DOM test doubles for Node 22 `node:test`.
// Must be imported and `installMockBrowser()` called BEFORE dynamically importing
// `@udan/digital-assistant-sdk` or any module that imports it (because SDK `detect.ts`
// captures `globalThis.chrome` once at module load time).

export interface MockChromeState {
    storage: Map<string, unknown>;
    installType: string;
    badgeText: string;
    badgeColor: string;
    redirectUrl: string;
    profileUserInfo: { id: string; email: string };
    manifestVersion: string;
    tabs: Array<{ id: number; active?: boolean; url?: string }>;
    sentTabMessages: Array<{ tabId: number; message: unknown }>;
    messageListeners: Array<
        (req: any, sender: any, sendResponse: (res: any) => void) => unknown
    >;
    storageListeners: Array<
        (
            changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
            area: string,
        ) => void
    >;
    tabActivatedListeners: Array<(activeInfo: { tabId: number }) => void>;
    launchWebAuthFlowHandler: (details: {
        url: string;
        interactive: boolean;
    }) => Promise<string | undefined>;
    getSelfShouldThrow: boolean;
    storageGetShouldThrow: boolean;
}

const state: MockChromeState = {
    storage: new Map<string, unknown>(),
    installType: 'development',
    badgeText: '',
    badgeColor: '',
    redirectUrl: 'https://lcnkfnijlogkgifbfhkcnmndhabnloco.chromiumapp.org/',
    profileUserInfo: { id: '', email: '' },
    manifestVersion: '1.1.0',
    tabs: [{ id: 1, active: true, url: 'https://example.test/' }],
    sentTabMessages: [],
    messageListeners: [],
    storageListeners: [],
    tabActivatedListeners: [],
    launchWebAuthFlowHandler: async () => {
        throw new Error('User interaction required.');
    },
    getSelfShouldThrow: false,
    storageGetShouldThrow: false,
};

let installed = false;

export function getMockChromeState(): MockChromeState {
    return state;
}

export function resetMockChrome(
    overrides: Partial<MockChromeState> = {},
): MockChromeState {
    state.storage.clear();
    state.installType = 'development';
    state.badgeText = '';
    state.badgeColor = '';
    state.redirectUrl =
        'https://lcnkfnijlogkgifbfhkcnmndhabnloco.chromiumapp.org/';
    state.profileUserInfo = { id: '', email: '' };
    state.manifestVersion = '1.1.0';
    state.tabs = [{ id: 1, active: true, url: 'https://example.test/' }];
    state.sentTabMessages.length = 0;
    state.launchWebAuthFlowHandler = async () => {
        throw new Error('User interaction required.');
    };
    state.getSelfShouldThrow = false;
    state.storageGetShouldThrow = false;
    Object.assign(state, overrides);
    return state;
}

export function installMockBrowser(): any {
    const g = globalThis as any;
    if (installed && g.chrome) return g.chrome;

    const chromeMock = {
        storage: {
            local: {
                async get(
                    keys?: string | string[] | Record<string, unknown> | null,
                ) {
                    if (state.storageGetShouldThrow) {
                        throw new Error('storage.local.get failed');
                    }
                    const out: Record<string, unknown> = {};
                    if (keys === null || keys === undefined) {
                        for (const [k, v] of state.storage.entries())
                            out[k] = v;
                        return out;
                    }
                    const list = Array.isArray(keys)
                        ? keys
                        : typeof keys === 'string'
                          ? [keys]
                          : Object.keys(keys);
                    for (const k of list) {
                        if (state.storage.has(k)) {
                            out[k] = state.storage.get(k);
                        } else if (
                            typeof keys === 'object' &&
                            !Array.isArray(keys) &&
                            k in keys
                        ) {
                            out[k] = (keys as Record<string, unknown>)[k];
                        }
                    }
                    return out;
                },
                async set(items: Record<string, unknown>) {
                    const changes: Record<
                        string,
                        { oldValue?: unknown; newValue?: unknown }
                    > = {};
                    for (const [k, v] of Object.entries(items)) {
                        changes[k] = {
                            oldValue: state.storage.get(k),
                            newValue: v,
                        };
                        state.storage.set(k, v);
                    }
                    for (const fn of [...state.storageListeners]) {
                        fn(changes, 'local');
                    }
                },
                async remove(keys: string | string[]) {
                    const list = Array.isArray(keys) ? keys : [keys];
                    const changes: Record<
                        string,
                        { oldValue?: unknown; newValue?: unknown }
                    > = {};
                    for (const k of list) {
                        if (state.storage.has(k)) {
                            changes[k] = {
                                oldValue: state.storage.get(k),
                                newValue: undefined,
                            };
                            state.storage.delete(k);
                        }
                    }
                    if (Object.keys(changes).length) {
                        for (const fn of [...state.storageListeners]) {
                            fn(changes, 'local');
                        }
                    }
                },
                async clear() {
                    state.storage.clear();
                },
            },
            onChanged: {
                addListener(
                    fn: (
                        changes: Record<
                            string,
                            { oldValue?: unknown; newValue?: unknown }
                        >,
                        area: string,
                    ) => void,
                ) {
                    state.storageListeners.push(fn);
                },
                removeListener(
                    fn: (
                        changes: Record<
                            string,
                            { oldValue?: unknown; newValue?: unknown }
                        >,
                        area: string,
                    ) => void,
                ) {
                    const idx = state.storageListeners.indexOf(fn);
                    if (idx >= 0) state.storageListeners.splice(idx, 1);
                },
            },
        },
        identity: {
            getRedirectURL() {
                return state.redirectUrl;
            },
            launchWebAuthFlow(
                details: { url: string; interactive: boolean },
                cb?: (url?: string) => void,
            ) {
                const promise = state.launchWebAuthFlowHandler(details);
                if (typeof cb === 'function') {
                    promise.then(
                        (res) => cb(res),
                        () => cb(undefined),
                    );
                    return undefined;
                }
                return promise;
            },
            getProfileUserInfo(
                _options: unknown,
                cb?: (info: { id: string; email: string }) => void,
            ) {
                const val = { ...state.profileUserInfo };
                if (typeof cb === 'function') {
                    cb(val);
                    return undefined;
                }
                return Promise.resolve(val);
            },
        },
        management: {
            async getSelf() {
                if (state.getSelfShouldThrow) {
                    throw new Error('management.getSelf unavailable');
                }
                return { installType: state.installType };
            },
        },
        runtime: {
            getURL(path: string) {
                return `chrome-extension://lcnkfnijlogkgifbfhkcnmndhabnloco/${path.replace(/^\/+/, '')}`;
            },
            getManifest() {
                return { version: state.manifestVersion };
            },
            onMessage: {
                addListener(
                    fn: (
                        req: any,
                        sender: any,
                        sendResponse: (res: any) => void,
                    ) => unknown,
                ) {
                    state.messageListeners.push(fn);
                },
                removeListener(
                    fn: (
                        req: any,
                        sender: any,
                        sendResponse: (res: any) => void,
                    ) => unknown,
                ) {
                    const idx = state.messageListeners.indexOf(fn);
                    if (idx >= 0) state.messageListeners.splice(idx, 1);
                },
            },
            async sendMessage(message: unknown) {
                return dispatchRuntimeMessage(message);
            },
        },
        tabs: {
            onActivated: {
                addListener(fn: (activeInfo: { tabId: number }) => void) {
                    state.tabActivatedListeners.push(fn);
                },
            },
            async query(queryInfo: { active?: boolean } = {}) {
                if (queryInfo.active) {
                    return state.tabs.filter((t) => t.active);
                }
                return [...state.tabs];
            },
            async sendMessage(tabId: number, message: unknown) {
                state.sentTabMessages.push({ tabId, message });
                return { ok: true };
            },
        },
        action: {
            setBadgeText({ text }: { text: string }) {
                state.badgeText = text;
            },
            getBadgeText() {
                return state.badgeText;
            },
            setBadgeBackgroundColor({ color }: { color: string }) {
                state.badgeColor = color;
            },
        },
    };

    g.chrome = chromeMock;
    g.browser = chromeMock;
    g.browserAPI = chromeMock;
    installed = true;
    return chromeMock;
}

export async function dispatchRuntimeMessage(
    request: unknown,
    sender: any = { tab: { id: 1 } },
): Promise<any> {
    if (state.messageListeners.length === 0) {
        throw new Error('No runtime.onMessage listener registered');
    }
    return new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error('Timed out waiting for sendResponse')),
            2000,
        );
        let responded = false;
        const sendResponse = (res: any) => {
            if (responded) return;
            responded = true;
            clearTimeout(timer);
            resolve(res);
        };
        for (const listener of [...state.messageListeners]) {
            try {
                const ret = listener(request, sender, sendResponse);
                if (ret !== true && !responded) {
                    // synchronous handler without async promise
                    clearTimeout(timer);
                }
            } catch (err) {
                clearTimeout(timer);
                reject(err);
                return;
            }
        }
    });
}

export function makeJwt(payload: Record<string, unknown>): string {
    const encode = (obj: Record<string, unknown>) =>
        Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

export function installDomMocks(): {
    eventTarget: EventTarget;
    localStore: Map<string, string>;
} {
    const g = globalThis as any;
    if (g.__udanDomMocks) return g.__udanDomMocks;

    const eventTarget = new EventTarget();
    const localStore = new Map<string, string>();
    const makeEl = (tag: string): any => ({
        tagName: tag.toUpperCase(),
        style: {},
        children: [],
        attributes: new Map<string, string>(),
        appendChild(child: any) {
            this.children.push(child);
            return child;
        },
        setAttribute(k: string, v: string) {
            this.attributes.set(k, String(v));
        },
        getAttribute(k: string) {
            return this.attributes.get(k) ?? null;
        },
        hasAttribute(k: string) {
            return this.attributes.has(k);
        },
        removeAttribute(k: string) {
            this.attributes.delete(k);
        },
        addEventListener: eventTarget.addEventListener.bind(eventTarget),
        removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
        dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
        closest: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
    });

    const headEl = makeEl('head');
    const bodyEl = makeEl('body');
    const htmlEl = makeEl('html');

    if (typeof g.CustomEvent === 'undefined') {
        g.CustomEvent = class CustomEvent<T = unknown> extends Event {
            detail: T;
            constructor(type: string, init?: CustomEventInit<T>) {
                super(type, init);
                this.detail = init?.detail as T;
            }
        };
    }

    const storageMock = {
        getItem: (k: string) => localStore.get(k) ?? null,
        setItem: (k: string, v: string) => {
            localStore.set(k, String(v));
        },
        removeItem: (k: string) => {
            localStore.delete(k);
        },
        clear: () => {
            localStore.clear();
        },
    };

    const documentMock: any = {
        head: headEl,
        body: bodyEl,
        documentElement: htmlEl,
        createElement: (tag: string) => makeEl(tag),
        createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
        getElementsByTagName: (tag: string) => {
            const t = tag.toLowerCase();
            if (t === 'head') return [headEl];
            if (t === 'body') return [bodyEl];
            if (t === 'html') return [htmlEl];
            return [];
        },
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: eventTarget.addEventListener.bind(eventTarget),
        removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
        dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
    };

    const windowMock: any = {
        document: documentMock,
        location: {
            hostname: 'app.example.test',
            host: 'app.example.test',
            href: 'https://app.example.test/',
            origin: 'https://app.example.test',
            search: '',
        },
        localStorage: storageMock,
        navigator: {
            userAgent: 'Mozilla/5.0 Chrome/130.0.0.0',
            clipboard: { writeText: async () => {} },
        },
        addEventListener: eventTarget.addEventListener.bind(eventTarget),
        removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
        dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
        CustomEvent: g.CustomEvent,
        UDAGlobalConfig: {},
    };

    g.document = documentMock;
    g.window = windowMock;
    g.localStorage = storageMock;
    if (typeof g.navigator === 'undefined') {
        g.navigator = windowMock.navigator;
    }
    if (typeof g.IntersectionObserver === 'undefined') {
        g.IntersectionObserver = class IntersectionObserver {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    }

    g.__udanDomMocks = { eventTarget, localStore };
    return g.__udanDomMocks;
}
