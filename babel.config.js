// Babel compiles only the few `.js` files in `src` (content scripts and loaders). `ts-loader` compiles the TypeScript.
module.exports = {
    presets: [
        ['@babel/preset-env', { targets: '> 0.25%, not dead', modules: false }],
    ],
};
