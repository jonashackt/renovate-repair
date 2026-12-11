# Renovate-Repair für andere Repos nutzbar machen

Stand: 2026-12-11. Status: **Plan freigegeben, nichts umgesetzt.** Die geteilten Teile kommen in dieses Repo (`jonashackt/renovate-repair`, öffentlich, Branch `main`, enthält bisher nur `LICENSE`). Erster Konsument ist `jonashackt/microservice-ui-nuxt-js`. `github-agentic-workflows` bleibt unverändert als Ein-Repo-Beispiel. `spring-boot-vuejs` bewusst später.

Dieses Dokument wurde am 2026-12-11 aus dem Tutorial-Repo hierher kopiert und ist ab jetzt hier maßgeblich. Eine eventuelle Kopie im Tutorial (`docs/renovate-repair-rollout-plan.md`) ist veraltet. Die Vorlagen (`skill-pr-reviewer.md`, `maven-dependency-upgrade-review`) liegen weiter im Tutorial-Repo unter `/home/jonashackt/dev/github-agentic-workflows`.

## So setzt man hier wieder an

1. Dieses Dokument lesen. Die Entscheidungen zu Ablageort und Name hat der Nutzer bestätigt, alle anderen Zeilen der Tabelle sind Annahmen des Assistenten und sollten bei Zweifel kurz abgeglichen werden.
2. Aktuellen Stand prüfen, nicht diesem Dokument glauben: `git log --oneline -10` in beiden Repos, `gh repo view jonashackt/renovate-repair`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`.
3. Mit Phase A beginnen (Aufgabenliste unten). Alle Befehle zum Nachprüfen der Fakten stehen bei den Fakten.
4. Nutzer arbeitet Deutsch, README und Code-Kommentare sind Englisch. Er will Änderungen erst nach Bestätigung committen und pusht direkt auf `main`.

## Ziel

Das Setup in `github-agentic-workflows` läuft Ende-zu-Ende: roter `build-publish` auf `renovate/**` → `skill-pr-reviewer` weckt einen Claude-Agenten → Fix-Commit von `renovate-repair[bot]` → grüner Build → Renovate mergt. Es ist aber an Java/Maven gekoppelt und trägt Repo-Konstanten. Ziel: einmal sauber verallgemeinern, dann pro Repo nur eine kleine Datei, zwei Secrets und eine App-Installation. Der Nutzer hat 100+ öffentliche Repos und will "einmal einrichten und liegen lassen".

## Entscheidungen

| Thema | Entscheidung | Warum | Status |
|---|---|---|---|
| Architektur | Dünner Workflow pro Repo + geteilte, parametrisierte Import-Datei + Remote-Skill | `workflow_run` feuert nur im Repo, das den Build besitzt, ein zentraler Agent geht nicht. Komplette Kopie per `gh aw add` würde 100 Kopien erzeugen, die driften. | Annahme |
| Ablageort | Eigenes Repo `jonashackt/renovate-repair`, Tags `v1`, `v2` | Saubere Versionierung, `github-agentic-workflows` bleibt das Tutorial. Passt zum Namen der App und des Bots (`renovate-repair[bot]`). | **bestätigt 2026-12-11** |
| Repo-Sichtbarkeit | Öffentlich | Remote-Imports und Remote-Skills lösen sich dann ohne Token auf (Annahme, nicht geprüft). Die Inhalte sind nicht geheim. | Annahme |
| App-Client-ID | Fest in der Shared-Datei (`Iv23li50gy9aPrpDllkM`) | Öffentlich und für alle Repos gleich. Der Nutzer wollte keine Variable pro Repo. | Annahme |
| Skill | Ein generischer Skill mit Stack-Referenzen | Mehrere Skills pro Ökosystem brechen bei Polyglot-Repos (Maven treibt npm). | Annahme |
| Reihenfolge | Erst Nuxt-Repo (nur Node), dann `spring-boot-vuejs` | Nutzer: Maven + npm sei ein "Komplexitätshammer". | **bestätigt** |
| Erster Konsument | `microservice-ui-nuxt-js` (nur Node) | Kleinster Fall ohne Java. Dort lässt sich auch der echte Regressionstest fahren, es gibt rote Renovate-PRs. | **bestätigt 2026-12-11** |
| Tutorial-Repo | `github-agentic-workflows` bleibt **unverändert** als "wie mache ich das in nur einem Repo" (Workflow, Skill und Lock-Datei bleiben dort, wie sie sind) | Zeigt die Lösung ohne Abstraktion. Das Maven-Setup dient dem neuen Repo nur als Vorlage. | **bestätigt 2026-12-11** |

Vom Nutzer **abgelehnt/verworfen**: Detailplan für `spring-boot-vuejs` jetzt.

## Belegte Fakten

### Java/Maven-Kopplung im aktuellen Setup (Stand Commit `85361e1`)

- `.github/skills/maven-dependency-upgrade-review/SKILL.md`: Name, `description` (Trigger `pom.xml`, `mvn package`, "Spring Boot / Maven (Java 21)"), Zeile 12 (`application.properties`, `WebSecurityConfiguration`), Zeile 17 (Repro-Befehl), Zeile 27 (`pom.xml`). Struktur: Checks, Fixing a broken build, GitHub Actions bumps, Escalating, Scope.
- `.github/workflows/skill-pr-reviewer.md`: `workflow_run.workflows: ["build-publish"]`, `branches: ["renovate/**"]`, Network-Eintrag `java`, `skills:` mit Pfad, Bash `mvn:*` (plus `git log:*`, `git diff:*`), `protected-files.exclude: /pom.xml`, Prompt-Text "Spring Boot 3.5 / Java 21 Maven" und `mvn package`.
- `.github/workflows/build-publish.yml`: Name `build-publish`, Job `build-and-test` ist Pflicht-Check.
- Bereits sprachunabhängig: Trigger- und `if:`-Struktur, Concurrency-Schlüssel (Branch + `conclusion`), `engine` mit Requesty und `model-catalog: false`, `checkout` des Fehler-Branches mit `fetch-depth: 0`, `tools.github` (`min-integrity: approved`, `trusted-users: renovate[bot]`), `safe-outputs` (`target: "*"`, `required-author: app/renovate`, `github-token-for-extra-empty-commit: none`, `github-app`), Prompt-Verfahren (PR finden, Patch/Minor/Major, reproduzieren, kleinste Änderung, Tests nie abschwächen, höchstens 2 Versuche über Nicht-Renovate-Commits gezählt, Eskalation per Review-Kommentar, `noop`, nie mergen), `renovate.json` (`gitIgnoredAuthors` mit `367013718+renovate-repair[bot]@users.noreply.github.com`, `rebaseWhen: conflicted`).
- Per-Repo-Werte heute: App-Client-ID, Secrets `APP_PRIVATE_KEY` und `ANTHROPIC_API_KEY`, Bot-Adresse in `renovate.json`, Build-Workflow-Name, Pflicht-Check-Name, Build-Befehl, Ökosystem-Allowlists.

### gh-aw: Teilen über mehrere Repos (Quelle: Repo `github/gh-aw`, `docs/src/content/docs/`)

Nachlesen mit `gh api repos/github/gh-aw/contents/<pfad> --jq .content | base64 -d`.

- `reference/imports.md`: Remote-Imports `owner/repo/path@ref` (Tag, Branch oder SHA, Cache nach SHA). Shared-Dateien haben kein `on:`. Importierbar sind u. a. `tools`, `network` (vereinigt), `safe-outputs`, `github-app`, `checkout`, `env`, `steps`, Markdown-Body. Parametrisierung per `import-schema` im Shared-File und `uses:`/`with:` im Aufrufer, Ersetzung mit `${{ github.aw.import-inputs.key }}` (Typen u. a. string, array). Grenzen: eine Datei höchstens einmal pro Graph, nur eine Agent-Datei, **`skills:` ist nicht importierbar**, `on:`/`if:`/Concurrency bleiben im Hauptworkflow, Lock-Dateien bleiben pro Repo.
- `reference/frontmatter.md` ("Frontmatter Skills"): `skills:` akzeptiert Remote `owner/repo/path@ref`; Refs werden beim Kompilieren auf SHAs festgenagelt.
- `guides/sharing-workflows.md`, `setup/working-with-workflows.mdx`: `gh aw add owner/repo/path@ref`, `source:` im Frontmatter, `gh aw update` mit 3-Way-Merge, 7 Tage Cooldown, Org-Rollout mit `--org/--repos --create-pull-request`.
- `patterns/central-repo-ops.md`, `reference/cross-repository.md`: Zentraler Worker nur für Schedule/Dispatch mit `target-repo`. Kein Weg für `workflow_run` über Repos hinweg.
- `reference/templating.md`: Im Body sind `vars.*` und `secrets.*` verboten. Pro-Repo-Werte gehen über `env: X: ${{ vars.X || 'default' }}` im Frontmatter und `${{ env.X }}` im Body. `workflow_run.workflows` ist als Literal zu behandeln.
- Nicht in der Doku: ob `gh aw update` bei persönlichen Accounts funktioniert, wie viele Remote-Importebenen erlaubt sind, wie man Lock-Datei-Drift bei vielen Repos prüft.

### Zielrepo `jonashackt/microservice-ui-nuxt-js` (geprüft am 2026-12-10)

Nachprüfen: `gh repo view jonashackt/microservice-ui-nuxt-js`, `gh api repos/jonashackt/microservice-ui-nuxt-js/contents/.github/workflows`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`.

- Default-Branch `main`, öffentlich, aktiv. Nuxt 3.17.7, Vue 3.5.17, `npm` mit `package-lock.json`, Tests `vitest run` (eine Spec `test/Logo.nuxt.spec.ts`), Node 22 in CI. Separates `deployment/` (Pulumi, TypeScript, eigenes `package.json` und Lockfile). Kein `.nvmrc`.
- **Es gibt keinen reinen CI-Workflow.** Zwei Workflows, beide `on: [push]` (alle Branches): `server-side-rendering-nodejs-container-paketo` (npm install, Test, Build, `pack build ... --publish` nach GHCR als `:latest`) und `static-site-pulumi-aws-s3-deploy` (Test, `nuxt generate`, `pulumi up -y` gegen AWS, benötigt AWS- und Pulumi-Secrets). Beide deployen heute auch von `renovate/**`-Branches.
- Renovate: `config:base`, `automerge: true`, `automergeType: branch`, Majors ohne Automerge.
- 10 offene Renovate-PRs (#74 happy-dom 21, #75 nuxt 4, #77 pulumi, #78 awsx 3, #79 vue, #80 buildpacks action, #81 nuxt 3.21.11, #82 @types/node, #83 playwright-core, #84 @pulumi/aws). Bei #84, #81, #80 scheitert nur der Pulumi-Workflow, der Paketo-Workflow ist grün. Bei #83, #82, #79, #78, #77, #75, #74 scheitern beide. Die Ursachen sind **nicht aus den Logs geprüft**.
- Schlussfolgerung (ungeprüft): Der rote Deploy-Check hält vermutlich auch Renovates Branch-Automerge auf, unabhängig vom Agenten.

### Zielrepo `jonashackt/spring-boot-vuejs` (später)

Default-Branch `master`. Maven-Multimodul (frontend + backend), Spring Boot 2.7.18, `java.version` 1.8. `frontend-maven-plugin` installiert Node 15.8.0 und ruft npm (Vue CLI 4.5, webpack 4, node-sass 8, Jest/ESLint sehr alt, Nightwatch mit chromedriver). Einziger Workflow `build.yml` (`name: build`, `on: [push]`, 6er-Java-Matrix plus `coverage` mit codecov). Ca. 33 offene PRs (13 Renovate, 2 Dependabot, ca. 12 Snyk), viele rot, vermutlich durch die Basis. Nicht minimal reparierbar: Vue CLI → Vite, ESLint 6 → 9, Jest 30, Spring Boot 2.7 → 3 (kollidiert mit Java-8/11-Matrix).

## Plan

### Phase A: Gemeinsame Teile bauen (nur im Repo `renovate-repair`)

`github-agentic-workflows` wird dabei **nicht angefasst**. Die dortigen Dateien (`.github/workflows/skill-pr-reviewer.md`, `.github/skills/maven-dependency-upgrade-review/`) sind nur die Vorlage.

- [ ] `shared/renovate-repair.md` anlegen (ohne `on:`): Engine, `tools.github`, `checkout`, `safe-outputs` inkl. `github-app`, Bash-Basis (`git log:*`, `git diff:*`), Network-Basis, Prompt-Verfahren. Parameter per `import-schema`: `build_cmd`, `stack`, `app_description`, `bash_tools` (Array), `network_ecosystems` (Array), `protected_excludes` (Array).
- [ ] Skill anlegen: `skills/dependency-upgrade-repair/SKILL.md` (generisches Verfahren, aus `maven-dependency-upgrade-review` abgeleitet) plus `references/npm.md` und `references/github-actions.md`. `references/maven.md` aus der Vorlage mitschreiben, aber als **ungetestet** markieren, bis ein Maven-Repo eingebunden ist. Der Agent liest nur die per `stack` genannten Referenzen, Dateierkennung (`pom.xml`, `package.json`) als Rückfall.
- [ ] README des Repos: was es tut, Architektur (ein Absatz), Onboarding-Checkliste pro Repo (Phase B), Verweis auf das Tutorial `github-agentic-workflows`. Topics setzen (`github-agentic-workflows`, `gh-aw`, `renovate`, `dependency-updates`).
- [ ] Tag `v1` setzen und pushen. Danach prüfen, dass sich Import und Skill aus einem Konsumenten auflösen (siehe Phase B).

### Phase B: `microservice-ui-nuxt-js` einbinden

Zuerst im Zielrepo, ohne Agent:
- [ ] Neuer Workflow `ci.yml` (`name: ci`): `npm install`, `npm run test`, `npm run build`, ohne Secrets und ohne Deploy.
- [ ] Beide Deploy-Workflows auf `branches: [main]` beschränken.
- [ ] Branch-Protection: Pflicht-Check `ci`.

Dann:
- [ ] Dünner Workflow `.github/workflows/renovate-repair.md` im Zielrepo, Vorlage ist `skill-pr-reviewer.md` aus dem Tutorial. Enthält nur `on:` (`workflow_run.workflows: ["ci"]`, `branches: ["renovate/**"]`), `if:` (nur bei `failure`), `concurrency` (Schlüssel aus Branch + `conclusion`), `skills: - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v1` und `imports: - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v1` mit `stack: npm`, `build_cmd: npm install && npm run test && npm run build`, `bash_tools: [npm:*, node:*]`, `network_ecosystems: [node]`, `protected_excludes: [/package.json, /package-lock.json]`. Danach `gh aw compile --approve` (neue Secrets lösen sonst die Sicherheitsabfrage aus).
- [ ] Secrets setzen: `gh secret set ANTHROPIC_API_KEY -R jonashackt/microservice-ui-nuxt-js` und `APP_PRIVATE_KEY` (der Schlüssel ist nur bei der Erstellung der App verfügbar, notfalls neuen Schlüssel erzeugen).
- [ ] App `renovate-repair` auf das Repo erweitern (nur manuell in der UI möglich).
- [ ] `renovate.json` im Zielrepo: `gitIgnoredAuthors`, `rebaseWhen: "conflicted"`, `config:base` → `config:recommended`.
- [ ] Erwarteter Agent-Umfang festhalten: nicht anfassen sollen Majors wie Nuxt 3 → 4 und `@pulumi/awsx` 3, nie Workflows. Der Agent eskaliert dann per Review-Kommentar.

### Phase C: später

`spring-boot-vuejs` (Stack `maven,npm`), zuerst Basis und Backlog klären.

## Verifikation

1. Phase A: Das Tutorial-Repo bleibt unverändert, einen Vorher/Nachher-Vergleich gibt es nicht. Stattdessen muss `gh aw compile` im Konsumenten fehlerfrei durchlaufen, und die Lock-Datei muss die erwarteten Teile enthalten (Safe-Outputs mit `required-author: app/renovate`, `github-app`, Bash-Allowlist aus den Parametern). Ein echter Test braucht einen **roten Renovate-PR** (`required-author` verhindert Tests mit eigenen Branches), und den gibt es im Nuxt-Repo.
2. Phase B: Rebase-Checkbox auf einem roten PR setzen (z. B. #83 oder #82). Erwartet: `ci` rot → Reviewer-Run → Fix von `renovate-repair[bot]` → `ci` grün → Renovate mergt.
3. Nach Änderung der Shared-Datei: `gh aw update` im Zielrepo testen.

## Offene Punkte

- [ ] Funktionieren Remote-Imports mit Array-Parametern und Remote-`skills:` bei einem persönlichen Account (Kompilieren und Laufzeit)? Rückfall: feste Profile (`maven`, `npm`) als getrennte Import-Dateien.
- [ ] Funktioniert `gh aw update` für Repos eines persönlichen Accounts?
- [ ] Gibt es ein Limit für Agent-Läufe pro Tag in gh-aw? Sonst weckt jeder rote PR einen Lauf. Bekannt ist nur die tägliche AIC-Schranke (5000 laut Logs).
- [ ] Sind `package.json` und `package-lock.json` in `protected_excludes` vertretbar? Lockfile-Änderungen sind sensibler als `pom.xml`.
- [ ] Ursache der roten Nuxt-PRs (Logs lesen).
- [ ] Bestätigung der übrigen Annahmen in der Entscheidungstabelle (Architektur, Client-ID in der Shared-Datei, ein generischer Skill, Sichtbarkeit öffentlich).
- [ ] Lösen sich Remote-Imports und Remote-Skills aus einem **öffentlichen** Repo ohne Token auf, sowohl beim Kompilieren als auch zur Laufzeit im Konsumenten? Das ist die erste Prüfung nach dem Tag `v1`.
- [ ] Reichen `npm:*` und `node:*` als Bash-Allowlist, oder braucht der Build `npx`?

## Bekannte Fallstricke aus dieser Sitzung

- Der Compiler setzt zurück, was Renovate in Lock-Dateien ändert (`node-version`, `gh-aw-actions`). Nach `gh aw upgrade` und `gh aw compile` ist das normal. Nicht an Lock-Dateien von Hand arbeiten.
- Neue Secrets im Frontmatter brauchen `gh aw compile --approve`.
- Ein übersprungener Reviewer-Run (grüner Build) belegt dieselbe Concurrency-Gruppe und bricht den laufenden Agent-Run ab. Deshalb steht die `conclusion` des auslösenden Runs im Schlüssel. Diesen Schlüssel in der dünnen Datei beibehalten.
- `gh pr list` zeigt nur die neuesten PRs. Ältere offene PRs mit `gh pr view <nr>` prüfen.
- Pushes mit `GITHUB_TOKEN` starten keine Workflows. Mit dem App-Token starten sie `build-publish`, ohne leeren Commit.
- Die App braucht `Actions: read` und `Checks: read`, sonst scheitert der `conclusion`-Job.
- Die Import-Pfade (`jonashackt/renovate-repair/...@v1`) stehen in den Workflow- und Lock-Dateien aller Konsumenten. Den Repo-Namen deshalb nicht mehr ändern.
- Das Tutorial-Repo hat einen Concurrency-Schlüssel und ein `if:` für den Maven-Fall. Beides in den dünnen Workflow des Konsumenten übernehmen, nicht neu erfinden.
