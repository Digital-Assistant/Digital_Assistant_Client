// Sample data for the UI behaviour tests: a recording as the backend returns it, and the panel config.

export interface NodeOptions {
    id: number;
    label: string;
    status?: string;
    meta?: Record<string, unknown>;
}

/** One recorded step (`userclicknodesSet` entry). `objectdata` is a JSON string, as in the backend. */
export function makeNode({ id, label, status, meta = {} }: NodeOptions): any {
    return {
        id,
        clickednodename: label,
        domain: 'app.example.test',
        urlpath: '/',
        html5: '0',
        clickedpath: '',
        objectdata: JSON.stringify({
            meta: { displayText: label, ...meta },
            node: {},
        }),
        ...(status ? { status } : {}),
    };
}

export interface RecordingOptions {
    id?: number | string;
    names?: string[];
    owner?: string;
    steps?: NodeOptions[];
    additionalParams?: Record<string, unknown>;
}

/** A recording as `fetchSearchResults` / `fetchRecord` return it. */
export function makeRecording({
    id = 42,
    names = ['Checkout flow'],
    owner = 'user-1',
    steps = [
        { id: 1, label: 'Open the cart' },
        { id: 2, label: 'Enter the address' },
        { id: 3, label: 'Pay' },
    ],
    additionalParams,
}: RecordingOptions = {}): any {
    return {
        id,
        name: JSON.stringify(names),
        usersessionid: owner,
        upVoteCount: 0,
        downVoteCount: 0,
        userclicknodesSet: steps.map(makeNode),
        ...(additionalParams ? { additionalParams } : {}),
    };
}

/** The panel config (`window.UDAGlobalConfig`) with the editing, permission and slow-replay features on. */
export function makeConfig(overrides: Record<string, unknown> = {}): any {
    return {
        environment: 'TEST',
        apiBaseUrl: 'https://test.example.invalid/api',
        realm: 'UDAN',
        clientId: 'uda-client',
        enableEditingOfRecordings: true,
        enablePermissions: true,
        permissions: { enableForAllDomains: true, hidden: true },
        enableSlowReplay: true,
        enableProfanity: false,
        enableStatusSelection: false,
        ...overrides,
    };
}
