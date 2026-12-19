/** @type {import('prettier').Config} */
module.exports = {
    semi: true,
    trailingComma: 'all',
    singleQuote: true,
    printWidth: 80,
    tabWidth: 4,
    overrides: [
        {
            files: ['*.yml', '*.yaml', '*.json'],
            options: {
                tabWidth: 2,
            },
        },
    ],
};
