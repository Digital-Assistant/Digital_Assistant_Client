# 0001. Stay on Babel 7 until babel-loader supports Babel 8

## Context

The webpack build compiles `.js` and `.jsx` files with `babel-loader` ([`webpack.config.js`](../../webpack.config.js)).
The Babel settings are in [`babel.config.js`](../../babel.config.js).

Dependabot proposed `@babel/core` 8.0.9 (pull request #609, closed). With Babel 8, the webpack build emits no assets
and exits 0. The loader in use was `babel-loader` 10.1.1, the latest release at the time. The bump is not
adoptable: no config change fixes the loader (pull request #609).

`babel.config.js` holds only `@babel/preset-env` with a browser target, because `ts-loader` compiles the TypeScript and
Babel sees only the few `.js` files in `src`. It uses none of the options that Babel 8 is known to remove
(`useBuiltIns`, `corejs`, `loose`, `isTSX`, `allExtensions`); the small config itself is not tested with Babel 8. The
branch `chore/babel-8` holds a rewrite of an earlier, much larger config.

Routine Dependabot version pull requests are now off (`open-pull-requests-limit: 0` in
[`.github/dependabot.yml`](../../.github/dependabot.yml)); the ignore rule below keeps Babel 8 out of security
updates and stays as the record for the manual bump window.

## Decision

1. Stay on Babel 7 (`@babel/core` 7.x in [`package.json`](../../package.json)).
2. Dependabot ignores semver-major updates of `@babel/*`
   ([`.github/dependabot.yml`](../../.github/dependabot.yml)).
3. Keep `babel.config.js` small. A new Babel plugin or preset needs a `.js` file in `src` that cannot work without it.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Merge the Babel 8 bump (pull request #609) | The build emits no assets and still exits 0 |
| Change the config for Babel 8 | Same failure: the loader, not the config, blocks it |
| Leave Dependabot as it is | It opens a new pull request for each new Babel 8 release, and each one fails the same way |

## Consequences

### Positive

- The build keeps producing assets.
- The ignore rule keeps a Babel 8 bump that cannot work out of Dependabot updates, and records why.

### Negative / Trade-offs

- The Babel 7 line is not updated to Babel 8 features until the block clears.
- The ignore rule hides every `@babel/*` major bump, not only Babel 8.

### Re-open trigger

Re-open this decision when `babel-loader` supports Babel 8. Then remove the ignore rule, update `@babel/core`,
`@babel/preset-env` and `babel-loader`, run the build and `scripts/ci` checks, and
test the extension (README, "Testing a change locally"), before merging.
