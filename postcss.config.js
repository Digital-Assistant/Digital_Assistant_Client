// PostCSS config for the panel style sheet (`src/styles/globals.css`), read by `postcss-loader`.
// Order matters: Tailwind builds the CSS first, then the host-defaults step reads the finished output.
// See docs/adr/0007-build-tailwind-for-shadow-dom.md.
module.exports = {
    plugins: [
        require('@tailwindcss/postcss'),
        require('./scripts/css/postcss-host-defaults.cjs'),
    ],
};
