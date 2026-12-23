# npm

Status: confirmed on real runs in `microservice-ui-nuxt-js` (fixes for happy-dom 21 and Nuxt 4, an escalation for TypeScript 7) and for a `deployment/` folder in `microservice-api-spring-boot` (escalation for TypeScript 7).

## Reproduce

- Install from the lockfile the way CI does: `npm ci` if CI uses it, otherwise `npm install`. Then run the test and build scripts from `package.json` (`npm run test`, `npm run build`). Read the `scripts` section instead of guessing names.
- Run each command on its own.

## Typical causes

- **Peer dependency conflicts** (`ERESOLVE`): a package now needs a newer or older peer. Check which package declares the peer range. Fixing it usually means bumping the peer too, only do that when the release notes say it is compatible. Do not add `--force` or `--legacy-peer-deps` to hide it.
- **Renamed or removed exports** after a minor or major bump: read the changelog of the package, then fix the import or call site.
- **TypeScript errors after `@types/*` or TypeScript bumps**: usually stricter types. Fix the code at the call site, do not widen types to `any`.
- **Test runner or environment packages** (vitest, jest, happy-dom, jsdom, playwright): a major bump often changes defaults or config keys. Check the migration guide before editing the config.
- **Node version**: a package may require a newer Node than CI uses. If the repo has `.node-version` (or `.nvmrc`) and the workflows read it (`node-version-file`), change that file, the setup step follows. If the version is hard-coded in a workflow, that is a pipeline change under `.github/`: escalate and name the file and the line.

## Lockfile

- Edit `package.json` and let npm regenerate `package-lock.json`, never edit the lockfile by hand.
- Keep the lockfile diff small. If `npm install` rewrites the lockfile although your fix does not need a change there (the npm version in the sandbox differs from the one that produced it), revert it with `git checkout -- <path to package-lock.json>` before you commit, and mention it if it matters. Commit a lockfile change only when the fix itself requires it.

## Escalate rather than fix

- Framework majors that need a migration (for example a new major of a meta framework with a new project layout).
- A package whose major drops support for the Node version CI uses.
- Failures that come from a deployment or cloud step, not from build and tests.

## Monorepo-ish layouts

If a subfolder has its own `package.json` (for example `deployment/`), the update PR names the folder it touches. Run the commands there (`cd deployment && npm install` works), and only if CI builds it. In a repo with `stack: maven,npm` the failing CI step tells which part broke, read the log first.
