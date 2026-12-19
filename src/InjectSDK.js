// Migrated to use @udan/digital-assistant-sdk package
import { checkBrowser, checkScreenSize } from '@udan/digital-assistant-sdk';
import { showDisabledScreenAlert } from './util/screenAlert';

let { enableUDAPlugin, udaBrowserVar, udaIdentifiedBrowser } = checkBrowser();

const screenResult = checkScreenSize();
global.isUDASdk = true;

if (enableUDAPlugin === false) {
    console.log('Plugin disabled for browser: ' + udaIdentifiedBrowser.name);
} else if (screenResult.enablePluginForScreen === false) {
    showDisabledScreenAlert(screenResult);
} else {
    require('./AuthService');
    require('./main');
}
