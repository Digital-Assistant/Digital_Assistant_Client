// Loaded first (UDAHeaders.js): starts click tracking before the page registers its listeners.
// Keep this entry free of SDK imports and of the message contract; see src/util/headers/clickTracking.ts.
import { initClickTracking } from './util/headers/clickTracking';

initClickTracking();
