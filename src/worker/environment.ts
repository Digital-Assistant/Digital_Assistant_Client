/**
 * Runtime environment (TEST or PROD) of the background worker: the build config that the worker's
 * SDK uses, the toolbar badge and the notice to the open tabs.
 *
 * First in the import order of `src/worker/`: it imports no other worker file.
 */
import { AppConfig, getBrowserVar } from '@udan/digital-assistant-sdk';

import {
    applyBuildConfig,
    chooseEnvironment,
    ENVIRONMENT_STORAGE_KEY,
    type Environment,
    type EnvironmentChoice,
} from '../config/runtimeEnvironment';
import { getTierStamp } from '../config/tierStamp';
import { describeError } from '../util/describeError';
import { TAB_ACTION } from '../messaging/contract';

/** The browser API of the worker, untyped: `management`, `action`, `storage` and `tabs` calls. */
export const anyBrowser = getBrowserVar() as any;

/**
 * Runtime environment (TEST or PROD). The worker has its own SDK instance: session key,
 * token and CheckUserSession calls run here, so it needs the environment too (not only
 * the page). `ownChoice` = options override, else the tier stamp (`tier.json`, store zips),
 * else install type (unpacked = TEST), else PROD. A TEST stamp refuses a PROD override and a
 * PROD `pageEnvironment`. A page that set `environment` itself sends it with its messages
 * (`pageEnvironment`) and wins for that message. getSelf() needs no permission and works in the worker only.
 */
let ownChoice: EnvironmentChoice = { environment: 'PROD', source: 'default' };
let installType: string | undefined;
let tierStamp: Environment | undefined;
let appliedEnvironment: Environment | undefined;
const appliedKeys = new Set<string>();
let environmentReady: Promise<EnvironmentChoice>;

export function applyEnvironment(environment: Environment) {
    if (appliedEnvironment === environment) return;
    appliedEnvironment = environment;
    applyBuildConfig(AppConfig, environment, { applied: appliedKeys });
}

/** The environment that is applied now; before the first apply, the extension's own. */
export function currentEnvironment(): Environment {
    return appliedEnvironment ?? ownChoice.environment;
}

async function refreshEnvironment(): Promise<EnvironmentChoice> {
    try {
        installType = (await anyBrowser.management.getSelf()).installType;
    } catch (err) {
        console.warn(
            '[UDA Background] management.getSelf failed, using PROD:',
            describeError(err),
        );
    }
    tierStamp = await getTierStamp((path) => anyBrowser.runtime.getURL(path));
    let override: unknown;
    try {
        override = (
            await anyBrowser.storage.local.get(ENVIRONMENT_STORAGE_KEY)
        )?.[ENVIRONMENT_STORAGE_KEY];
    } catch (err) {
        console.warn(
            '[UDA Background] reading the environment override failed:',
            describeError(err),
        );
    }
    ownChoice = chooseEnvironment(installType, override, tierStamp);
    applyEnvironment(ownChoice.environment);
    updateBadge();
    return ownChoice;
}

/** Toolbar badge: "TEST" while the extension's own environment is TEST. */
function updateBadge() {
    const action = anyBrowser.action;
    if (!action?.setBadgeText) return;
    action.setBadgeText({
        text: ownChoice.environment === 'TEST' ? 'TEST' : '',
    });
    action.setBadgeBackgroundColor?.({ color: '#d97706' });
}

export function environmentInfo() {
    return {
        environment: ownChoice.environment,
        source: ownChoice.source,
        installType,
        tierStamp,
    };
}

/** Startup: choose and apply the worker's own environment. */
export function startEnvironment() {
    environmentReady = refreshEnvironment();
}

/** Resolves when the latest choice of the environment is applied. */
export function whenEnvironmentReady(): Promise<EnvironmentChoice> {
    return environmentReady;
}

/** `storage.onChanged`: the options page changed the override: re-apply, then tell the open tabs. */
export function onStorageChanged(
    changes: Record<string, unknown>,
    area: string,
) {
    if (area !== 'local' || !changes[ENVIRONMENT_STORAGE_KEY]) return;
    environmentReady = refreshEnvironment();
    environmentReady.then(async () => {
        try {
            const tabs = await anyBrowser.tabs.query({});
            for (const tab of tabs) {
                if (tab.id !== undefined) {
                    Promise.resolve(
                        anyBrowser.tabs.sendMessage(tab.id, {
                            action: TAB_ACTION.ENVIRONMENT_CHANGED,
                            data: environmentInfo(),
                        }),
                    ).catch(() => {});
                }
            }
        } catch (err) {
            console.warn(
                '[UDA Background] could not notify tabs of the environment change:',
                describeError(err),
            );
        }
    });
}
