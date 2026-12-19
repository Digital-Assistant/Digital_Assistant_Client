import { createRoot } from 'react-dom/client';
import App from './App';
import { initRuntimeEnvironment } from './services/runtimeEnvironment';

// createRoot(document.getElementById("root")!).render(<App />);

/**
 * creating shadow root element for UDAN plugin
 */

const htmlTag = document.querySelector('html');

// create the udan-root host element (a custom element name: valid, and it cannot clash with a page tag)
const udanContainer = document.createElement('udan-root');

// react mounter
const rootDiv = document.createElement('div');
rootDiv.id = 'udan-react-root';
rootDiv.classList.add('uda_exclude');

// const rootShadow = rootDiv.attachShadow({ mode: "open" });
udanContainer.appendChild(rootDiv);

// The host stays a child of <html>. Tested in Chromium with <body> as the parent: body.replaceWith(...) or
// body.innerHTML = "" removes the panel, there is no <body> to append to at document_start, and a body with
// transform, filter or contain: paint moves, scales or clips the position: fixed panel. <html> had none of these.
if (htmlTag) {
    htmlTag.appendChild(udanContainer);
}

// attach shadow to the container
export const shadowHost = document.getElementById('udan-react-root');
if (!shadowHost) {
    // only reachable when the page has no <html> element to hold the host
    throw new TypeError('The udan-react-root element is not in the page');
}

// adding react application into shadow dom

// The open shadow root of the host (the same object as shadowHost.shadowRoot)
const shadowRoot = shadowHost.attachShadow({ mode: 'open' });

// Create div element for react to render into
const reactDiv = document.createElement('div');
reactDiv.setAttribute('id', 'udan-react-app-root');

// Append react root to shadow root
shadowRoot.appendChild(reactDiv);

// The panel renders into reactDiv, the element created above for it, not into the shadow root itself.
const reactRoot = createRoot(reactDiv);

// Render once the environment (TEST or PROD) is known (or after a short timeout), so the
// first requests of the panel already go to the right backend.
initRuntimeEnvironment().then(() => reactRoot.render(<App />));
