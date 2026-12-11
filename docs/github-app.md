# The `renovate-repair` GitHub App

The agent pushes its fix with the token of a GitHub App. That has two effects the default `GITHUB_TOKEN` can't give you:

- A push with `GITHUB_TOKEN` doesn't start workflow runs, so the fix would never get built. A push with an App token does.
- The commit comes from `renovate-repair[bot]`, a service account with only the permissions it needs. gh-aw has a PAT workaround (secret `GH_AW_CI_TRIGGER_TOKEN`) that pushes an extra empty commit `ci: trigger checks` instead, but that commit is authored by you and makes Renovate mark the PR as _Edited/Blocked_.

The token is minted per run and revoked afterwards, so there is no PAT to rotate. Despite the name nobody uses the App, it is just a role. You register it once and reuse it for every repository.

## 1. Register the App

Go to https://github.com/settings/apps/new (or the settings of your organization):

- __GitHub App name__: `renovate-repair` (must be globally unique, add a prefix if it is taken). The bot login becomes `<slug>[bot]`.
- __Homepage URL__: any valid URL, GitHub only requires a value. It shows up on the App's public page, so link to the place that explains what the App is for, e.g. this repository.
- __Webhook__: uncheck _Active_, the App only gets used for tokens.
- __Repository permissions__:
  - `Contents: Read and write` to push the fix
  - `Pull requests: Read and write` for review comments
  - `Issues: Read and write`, gh-aw opens an issue when the agent reports a failure
  - `Actions: Read-only` and `Checks: Read-only`: the final `conclusion` job of every run asks for these. Without them it fails with "The permissions requested are not granted to this installation", even though the fix was pushed.
  - `Metadata: Read` is added automatically.
  - No `Workflows` permission on purpose: the App can't touch `.github/workflows/`, which matches gh-aw's protection of that folder.
- __Where can this GitHub App be installed?__: _Only on this account_

These permissions are derived from the safe outputs in [shared/renovate-repair.md](../shared/renovate-repair.md). If a run complains about a missing one, add it in the App's settings and accept the changed permissions on the installation.

![](create-github-app-for-ai-pr-reviewer-01.png)

![](create-github-app-for-ai-pr-reviewer-02.png)

## 2. Create a private key

After registering the App there is a hint at the top of its settings page: _Registration successful. You must generate a private key in order to install your GitHub App_. Click on `New key`, which downloads a `.pem` file into `~/Downloads`. Move it out of there right away (step 4). Note the __Client ID__ at the top of the page. It is public and already written into `shared/renovate-repair.md` for my App, so consumers don't need it. If you use your own App, replace it there.

## 3. Install the App

Click on _Install App_ in the left menu of the App's settings, press `Install` next to your account under `Choose an account to install renovate-repair on:`, and finish with `Install`. You can pick the repositories now or later:

- `Only select repositories`: pick the repos the agent should look after. Every new repo has to be added by hand under https://github.com/settings/installations, the repo's own settings can't do this.
- `All repositories`: covers repositories you create later too, at the price of write access to all of them.

Either way a single run gets less than the installation. The shared file sets no `repositories` field, and without it the gh-aw docs say the minted token is limited to the repository the workflow runs in (only `repositories: ["*"]` opens it to everything).

You can also upload my [AI generated logo](Blue-Badge-Claude-with-Paint-Roller.png) under `Display information` in the App's settings.

## 4. Store the private key

Move the key from `~/Downloads` to a place of its own, readable only by you, then set it as a repository secret:

```shell
mkdir -p -m 700 ~/.config/renovate-repair
mv ~/Downloads/renovate-repair.*.private-key.pem ~/.config/renovate-repair/private-key.pem
chmod 600 ~/.config/renovate-repair/private-key.pem

# reads the key from stdin, so it never shows up in the command line or the process list
gh secret set GHAPP_PRIVATE_KEY -R jonashackt/<repo> < ~/.config/renovate-repair/private-key.pem
```

A personal account has no account-wide Actions secrets (an organization has), so the secret has to be set in every repository. The key stays in `~/.config/renovate-repair/`, so for many repos only the last line repeats, e.g. in a loop:

```shell
for r in repo-a repo-b; do
  gh secret set GHAPP_PRIVATE_KEY -R jonashackt/$r < ~/.config/renovate-repair/private-key.pem
done
```

Alternatively generate one key per repository. An App can have several keys, each revocable on its own.

A few notes on the key:

- GitHub shows it only once. Keep a second copy in a password manager. Losing it isn't dramatic: generate a new one in the App's settings and delete the old one separately.
- Keep `*.pem` out of Git: `echo '*.pem' >> ~/.config/git/ignore` (the default path of Git's global ignore file).
- To rotate: generate a new key, replace the file, set the secret again in every repo, then delete the old key in the App's settings.

## 5. Nothing to add to the workflow

The `github-app` block with the Client ID and `secrets.GHAPP_PRIVATE_KEY` already sits in [shared/renovate-repair.md](../shared/renovate-repair.md), together with `github-token-for-extra-empty-commit: none`, which removes the PAT fallback from the compiled workflow for good. A consumer only needs the secret from step 4. The first `gh aw compile` in a consumer needs `--approve`, because gh-aw treats a new secret as a security-relevant change. Review the listed secret (`GHAPP_PRIVATE_KEY`) first.

Check on the first run that the build starts for the fix commit and that the commit is authored by `renovate-repair[bot]`.

## Make Renovate accept the fix commits

Renovate decides by commit author whether a PR was "edited", and `renovate-repair[bot]` is not `renovate[bot]`. Without help it posts an _Edited/Blocked Notification_ and doesn't merge the PR. The `gitIgnoredAuthors` setting that fixes this is in the [README](../README.md#use-it-in-your-repo).
