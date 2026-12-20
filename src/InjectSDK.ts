// Migrated to use @udan/digital-assistant-sdk package
import { checkBrowser, checkScreenSize } from '@udan/digital-assistant-sdk';
import { showDisabledScreenAlert } from './util/screenAlert';

const { enableUDAPlugin, udaIdentifiedBrowser } = checkBrowser();

const screenResult = checkScreenSize();
globalThis.isUDASdk = true;

if (enableUDAPlugin === false) {
    // `udaIdentifiedBrowser` is null for a browser that the SDK does not know.
    console.log('Plugin disabled for browser: ' + udaIdentifiedBrowser?.name);
} else if (screenResult.enablePluginForScreen === false) {
    showDisabledScreenAlert(screenResult);
} else {
    // `AuthService` must load before `main`, and neither may load when a check above fails, so
    // these are not static imports (a static import runs on every load). `eager` keeps each
    // module in this bundle: no extra chunk, one file for the entry.
    void import(/* webpackMode: "eager" */ './AuthService').then(
        () => import(/* webpackMode: "eager" */ './main'),
    );
}
