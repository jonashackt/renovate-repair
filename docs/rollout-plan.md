# Renovate-Repair für andere Repos nutzbar machen

Stand: 2026-12-16. Status: **Phase A und B abgeschlossen, das Setup läuft im Nuxt-Repo Ende-zu-Ende (Reparatur, Eskalation per Inline-Kommentar, Automerge). `v1` zeigt auf `52df441`. Offen sind Haltbarkeit des Versuchszählers bei einem echten Rebase, ein Drift-Check für Lock-Dateien und Phase C.** Die geteilten Teile liegen in diesem Repo (`jonashackt/renovate-repair`, öffentlich, Branch `main`). Erster Konsument ist `jonashackt/microservice-ui-nuxt-js`. `github-agentic-workflows` bleibt unverändert als Ein-Repo-Beispiel. `spring-boot-vuejs` bewusst später.

Dieses Dokument wurde am 2026-12-11 aus dem Tutorial-Repo hierher kopiert und ist ab jetzt hier maßgeblich. Eine eventuelle Kopie im Tutorial (`docs/renovate-repair-rollout-plan.md`) ist veraltet. Die Vorlagen (`skill-pr-reviewer.md`, `maven-dependency-upgrade-review`) liegen weiter im Tutorial-Repo unter `/home/jonashackt/dev/github-agentic-workflows`.

## So setzt man hier wieder an

1. Dieses Dokument lesen. Die Entscheidungen zu Ablageort und Name hat der Nutzer bestätigt, alle anderen Zeilen der Tabelle sind Annahmen des Assistenten und sollten bei Zweifel kurz abgeglichen werden.
2. Aktuellen Stand prüfen, nicht diesem Dokument glauben: `git log --oneline -10` in beiden Repos, `gh repo view jonashackt/renovate-repair`, `gh pr list -R jonashackt/microservice-ui-nuxt-js`.
3. Phase A und B sind erledigt. Weiter mit den offenen Punkten unten und Phase C. Alle Befehle zum Nachprüfen der Fakten stehen bei den Fakten.
4. Nutzer arbeitet Deutsch, README und Code-Kommentare sind Englisch. Er will Änderungen erst nach Bestätigung committen und pusht direkt auf `main`.

## Ziel

Das Setup in `github-agentic-workflows` läuft Ende-zu-Ende: roter `build-publish` auf `renovate/**` → `skill-pr-reviewer` weckt einen Claude-Agenten → Fix-Commit von `renovate-repair[bot]` → grüner Build → Renovate mergt. Es ist aber an Java/Maven gekoppelt und trägt Repo-Konstanten. Ziel: einmal sauber verallgemeinern, dann pro Repo nur eine kleine Datei, zwei Secrets und eine App-Installation. Der Nutzer hat 100+ öffentliche Repos und will "einmal einrichten und liegen lassen".

## Architektur

Ablauf und Leitplanken stehen in der [README](../README.md), Abschnitt "How it works". Sie ist die einzige Quelle, hier nicht doppeln.

Aufteilung für die Umsetzung: Was `on:` oder `permissions:` betrifft, bleibt im dünnen Workflow des Konsumenten (nicht importierbar). Alles Übrige (Engine, Tools, Safe-Outputs, Prompt) liegt in `shared/renovate-repair.md`. Der Skill kommt über `skills:` direkt aus diesem Repo.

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
| Evals | Nicht in die Shared-Datei übernehmen | Der Judge unterstützt nur Copilot oder OpenAI, nicht Claude oder Requesty. Im Tutorial wurden sie entfernt. | **bestätigt 2026-12-10** |
| Lock-Dateien und Renovate | Renovate darf `.lock.yml` bumpen (`node-version`, `gh-aw-actions`), keine Ausnahme per `packageRules` | Wer einmal einrichtet und liegen lässt, kompiliert nicht neu, also gibt es kein Ping-Pong. Der Preis: Mischzustand der Lock-Datei, ein ungetesteter Node-Major möglich. | **bestätigt 2026-12-10** |
| `privileged-checkout`-Warnung | Akzeptiert, Checkout bleibt auf dem Branch-Namen (`workflow_run.head_branch`) | Trigger nur für Branches `renovate/**` und den Bot `renovate[bot]`. `head_sha` zu pinnen wurde als zu aufwendig verworfen. | **bestätigt 2026-12-09** |
| Secret-Name der App | `GHAPP_PRIVATE_KEY` statt `APP_PRIVATE_KEY` | Verwechslungsgefahr mit anderen App-Keys. `GITHUB_` als Präfix ist bei Secrets verboten. | **bestätigt 2026-12-11** |
| Automerge | Generell an, auch für Majors. Ausnahme per `packageRules` für Code, den `ci` nicht testen kann (`deployment/**`) | Der Bot soll sich kümmern, weil bei vielen Repos keine Zeit für manuelle Merges ist. Tor sind `ci` und der Agent. | **bestätigt 2026-12-11** |
| Versuchszähler | Über frühere Kommentare von `renovate-repair[bot]` am PR, nicht über Commits. Frühere Eskalation: `noop` | Renovate rebased bei Konflikten (z. B. `package-lock.json`) und verwirft die Commits des Agenten. Die Kommentare bleiben. | **bestätigt 2026-12-11**, Wirkung ungetestet |
| Modus "andere PRs reviewen" (`pull_request: ready_for_review`) | Empfehlung: weglassen | Hat mit der Reparatur roter Renovate-PRs nichts zu tun, kostet pro Konsument einen zusätzlichen Trigger und verlängert den Prompt. | **offen** |

Vom Nutzer **abgelehnt/verworfen**: Detailplan für `spring-boot-vuejs` jetzt.

## Belegte Fakten

### Java/Maven-Kopplung im aktuellen Setup (Stand Commit `85361e1`)

- `.github/skills/maven-dependency-upgrade-review/SKILL.md`: Name, `description` (Trigger `pom.xml`, `mvn package`, "Spring Boot / Maven (Java 21)"), Zeile 12 (`application.properties`, `WebSecurityConfiguration`), Zeile 17 (Repro-Befehl), Zeile 27 (`pom.xml`). Struktur: Checks, Fixing a broken build, GitHub Actions bumps, Escalating, Scope.
- `.github/workflows/skill-pr-reviewer.md`: `workflow_run.workflows: ["build-publish"]`, `branches: ["renovate/**"]`, Network-Eintrag `java`, `skills:` mit Pfad, Bash `mvn:*` (plus `git log:*`, `git diff:*`), `protected-files.exclude: /pom.xml`, Prompt-Text "Spring Boot 3.5 / Java 21 Maven" und `mvn package`.
- `.github/workflows/build-publish.yml`: Name `build-publish`, Job `build-and-test` ist Pflicht-Check.
- Bereits sprachunabhängig: Trigger- und `if:`-Struktur, Concurrency-Schlüssel (Branch + `conclusion`), `engine` mit Requesty und `model-catalog: false`, `checkout` des Fehler-Branches mit `fetch-depth: 0`, `tools.github` (`min-integrity: approved`, `trusted-users: renovate[bot]`), `safe-outputs` (`target: "*"`, `required-author: app/renovate`, `github-token-for-extra-empty-commit: none`, `github-app`), Prompt-Verfahren (PR finden, Patch/Minor/Major, reproduzieren, kleinste Änderung, Tests nie abschwächen, höchstens 2 Versuche über Nicht-Renovate-Commits gezählt, Eskalation per Review-Kommentar, `noop`, nie mergen), `renovate.json` (`gitIgnoredAuthors` mit `367013718+renovate-repair[bot]@users.noreply.github.com`, `rebaseWhen: conflicted`).
- Per-Repo-Werte heute: App-Client-ID, Secrets `GHAPP_PRIVATE_KEY` und `ANTHROPIC_API_KEY`, Bot-Adresse in `renovate.json`, Build-Workflow-Name, Pflicht-Check-Name, Build-Befehl, Ökosystem-Allowlists.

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

- [x] `shared/renovate-repair.md` anlegen (ohne `on:` und ohne `permissions:`, beides bleibt im Konsumenten): Engine (`claude` mit `ANTHROPIC_BASE_URL: https://router.eu.requesty.ai`, `model-catalog: false`), `tools.github` (`toolsets: [repos, issues, pull_requests]`, `min-integrity: approved`, `trusted-users: [renovate[bot]]`), `checkout` (`ref: ${{ github.event.workflow_run.head_branch }}`, `fetch-depth: 0`), `safe-outputs` (`github-app` mit Client-ID und `GHAPP_PRIVATE_KEY`, `push-to-pull-request-branch` mit `target: "*"`, `required-author: app/renovate`, `github-token-for-extra-empty-commit: none`, `protected-files: request-review` mit Ausnahme aus `protected_excludes`, `create-pull-request-review-comment`), Bash-Basis (`git log:*`, `git diff:*`), Network-Basis (`defaults` plus `router.eu.requesty.ai`), Prompt-Verfahren (Vorlage: Prompt von `skill-pr-reviewer.md`, inklusive "pull_request_number mitgeben", jeden Befehl einzeln ausführen). Parameter per `import-schema`: `build_cmd`, `stack`, `app_description`, `protected_excludes` (Array). Prüfen, ob `timeout-minutes` importierbar ist, sonst bleibt es im Konsumenten.
  - Ergebnis: Engine (`claude`, Requesty, `model-catalog`), `permissions:`, `timeout-minutes`, `on:`, `skills:` sind laut Imports-Doku **nicht importierbar** (von `engine` nur `engine.mcp`) und bleiben im dünnen Workflow. Array-Parameter lassen sich nur als **ganze Liste** einsetzen (`bash: ${{ ...bash_tools }}`), nicht als Eintrag in einer Liste mit festen Einträgen. **Überholt (2026-12-11):** Ein erster Entwurf hatte dafür `shared/renovate-repair-base.md` als verschachtelten Import. Das ist weg: Die Imports-Doku sagt, `tools.bash` und `network.allowed` werden zwischen Import und Hauptworkflow zusammengeführt (Listen verketten bzw. vereinigen). Die Parameter `bash_tools` und `network_ecosystems` entfallen, feste Einträge stehen in der Shared-Datei, der Konsument ergänzt `tools.bash` und `network.allowed` für seinen Build selbst. Nur `protected_excludes` bleibt Parameter (`safe-outputs` wird nicht gemerged, der Hauptworkflow würde den ganzen Typ überschreiben). Die Doku nennt `bash:` ohne `allowed:` als Liste, die Lock-Datei enthält die erwarteten Einträge.
  - Geprüft im Test-Konsumenten (lokale Imports, jetzt `test/consumer-npm/`): kompiliert ohne Fehler, in der Lock-Datei sind `Bash(npm:*)`, `Bash(node:*)`, `Bash(git log:*)`, `registry.npmjs.org`, `protected_files_path_exclude`, `required_author: app/renovate`, `github-app`, der Prompt mit den eingesetzten Werten und der Skill. Warnungen: `engine.cooldown` und zweimal `privileged-checkout` (bekannt, akzeptiert). Der dünne Workflow braucht einen Markdown-Body, sonst `no markdown content found`.
- [x] Skill anlegen: `skills/dependency-upgrade-repair/SKILL.md` (generisches Verfahren, aus `maven-dependency-upgrade-review` abgeleitet) plus `references/npm.md` und `references/github-actions.md`. `references/maven.md` aus der Vorlage mitschreiben, aber als **ungetestet** markieren, bis ein Maven-Repo eingebunden ist. Der Agent liest nur die per `stack` genannten Referenzen, Dateierkennung (`pom.xml`, `package.json`) als Rückfall.
- [x] README des Repos: was es tut, die Architektur aus dem Abschnitt oben (Ablauf und Leitplanken, kurz halten), Onboarding-Checkliste pro Repo (Phase B), Verweis auf das Tutorial `github-agentic-workflows` für Details zu Requesty-Engine, GitHub App und Branch-Protection (dort ausführlich beschrieben, nicht doppeln). Topics setzen (`github-agentic-workflows`, `gh-aw`, `renovate`, `dependency-updates`).
  - Ergebnis: README und Snippet sind aktualisiert. Topics gesetzt am 2026-12-11 (`github-agentic-workflows`, `gh-aw`, `renovate`, `dependency-updates`).
- [x] Test-Konsument `test/consumer-npm/` plus `test/compile.sh` und `.github/workflows/ci.yml` (kompiliert bei jedem Push, prüft die Lock-Datei per grep). Lokal grün. Nicht abgedeckt: Remote-Auflösung (`@v1`). `ci.yml` installiert `gh-aw` ungepinnt, bei Drift der Version den Install pinnen.
- [x] Tag `v1` gesetzt (Commit `d90547b`), CI grün. Ein Wegwerf-Test am 2026-12-11 (nicht im Repo behalten, zu aufwendig) bestätigte: Remote-Import und Remote-Skill aus dem öffentlichen Repo lösen ohne Token auf, der Skill wird auf eine SHA gepinnt. Nicht geprüft: Laufzeit im Konsumenten.

### Phase B: `microservice-ui-nuxt-js` einbinden

Zuerst im Zielrepo, ohne Agent:
- [x] Neuer Workflow `ci.yml` (`name: ci`): `npm install`, `npm run test`, `npm run build`, ohne Secrets und ohne Deploy.
- [x] Beide Deploy-Workflows auf `branches: [main]` beschränken.
- [x] Branch-Protection: Pflicht-Check `ci` (Ruleset mit Pull-Request-Pflicht, `automergeType` ist deshalb `"pr"`). **Achtung:** Das Nuxt-Repo nutzt `automergeType: "branch"`, Renovate pusht dort direkt auf `main`. Verlangt ein Ruleset "Require a pull request before merging" (wie im Tutorial), kann es das nicht mehr (nicht getestet, übliche GitHub-Logik). Dann in `renovate.json` auf `automergeType: "pr"` umstellen.

Dann:
- [x] Dünner Workflow `.github/workflows/renovate-repair.md` im Zielrepo, Vorlage ist `skill-pr-reviewer.md` aus dem Tutorial. Enthält nur, was sich nicht importieren lässt: `on:` mit **`bots: ["renovate[bot]"]`** (ohne das scheitert die Rollenprüfung, `renovate[bot]` hat im Repo die Berechtigung `none`, und der Agent-Job wird übersprungen), `workflow_run.workflows: ["ci"]` und `branches: ["renovate/**"]`, `if:` (nur bei `failure`), `concurrency` (Schlüssel aus Branch + `conclusion`), **`permissions:`** (`contents`, `issues`, `pull-requests`, `actions` jeweils `read`, laut Doku werden Berechtigungen aus Imports nur geprüft, nicht übernommen), `skills: - jonashackt/renovate-repair/skills/dependency-upgrade-repair@v1` und `imports: - uses: jonashackt/renovate-repair/shared/renovate-repair.md@v1` mit `stack: npm`, `build_cmd: npm install && npm run test && npm run build`, `protected_excludes: [/package.json, /package-lock.json]`. Zusätzlich im dünnen Workflow selbst `network.allowed: [node]` und `tools.bash: [npm:*, node:*]` (werden mit den festen Einträgen der Shared-Datei zusammengeführt, es sind keine Parameter). Lauffähige Vorlage: `test/consumer-npm/renovate-repair.md` in diesem Repo. Danach `gh aw compile --approve` (neue Secrets lösen sonst die Sicherheitsabfrage aus).
- [x] Secrets setzen: `gh secret set ANTHROPIC_API_KEY -R jonashackt/microservice-ui-nuxt-js` (das ist ein **Requesty-Schlüssel**, siehe Tutorial-README, Abschnitt zu `ANTHROPIC_AUTH_TOKEN` gegen `ANTHROPIC_API_KEY`) und `GHAPP_PRIVATE_KEY` (der Schlüssel ist nur bei der Erstellung der App verfügbar, notfalls neuen Schlüssel erzeugen).
- [x] App `renovate-repair` auf das Repo erweitern (nur manuell in der UI möglich).
- [x] `renovate.json` im Zielrepo: `gitIgnoredAuthors`, `rebaseWhen: "conflicted"`, `config:base` → `config:recommended`.
- [x] Erwarteter Agent-Umfang festhalten (Praxis weicht ab, siehe Ergebnisse): nicht anfassen sollen Majors wie Nuxt 3 → 4 und `@pulumi/awsx` 3, nie Workflows. Der Agent eskaliert dann per Review-Kommentar.

### Ergebnisse Phase B (2026-12-11)

- **PR #74 (happy-dom 21):** `ci` rot, Agent hob `@nuxt/test-utils` auf 3.23.0 und erzeugte die Lockfile neu, `ci` grün. Rund 66 AIC.
- **PR #75 (Nuxt 4):** Der Agent eskalierte nicht, sondern hob `nuxt` 4, `@nuxt/test-utils` 4.5.0 und `vitest` 5 an, `ci` grün. Rund 364 AIC, Agent-Job 14:15 Minuten bei 15 Minuten Timeout, gesamter Lauf rund 17 Minuten. Das ist mehr als die Leitplanke "keine Migrationen" erwarten lässt.
- **Schleife:** #75 war `CONFLICTING`, Renovate rebasete den Branch und der Fix-Commit war weg. `ci` wurde wieder rot und ein zweiter Agent-Lauf startete (von Hand abgebrochen). Ursache: Der Zähler zählte Commits. Behoben durch den Zähler über Kommentare, im Repo noch nicht mit einem echten Rebase getestet. Der Lauf kostet ohne Begrenzung nur die tägliche AIC-Schranke (5000) als Bremse.
- **Deploy-Workflows nur auf `main`:** Renovate mergte danach Pulumi-Updates (#84) allein auf grünes `ci`. Gegenmaßnahme im Nuxt-Repo: `tsc --noEmit -p deployment` in `ci` (fängt Typbrüche, keine AWS-Laufzeitfehler) und `packageRules` mit `automerge: false` für `deployment/**`.
- **Unabhängig vom Agenten:** Der Pulumi-Deploy auf `main` ist rot (`PutBucketAcl ... MissingSecurityHeader` bei `aws.s3.BucketAclV2`, vermutlich AWS-seitig, nicht verifiziert). Außerdem meldet Renovate bei #74 und #75 `Artifact update failure` (`EALLOWREMOTE` beim Lockfile-Update).
- **Zweiter Lauf auf #75 nach dem Rebase (mit Kommentar-Zähler):** Der Agent las die Kommentare, reproduzierte den Build und patchte `node_modules/vitest`, um einen Fehler auszugeben. Nach rund 10 Minuten endete er ohne Push, Kommentar und `noop` (`success`, keine Spur im PR). Der Zähler war damit nur teilweise geprüft (keine Schleife, aber auch keine sichtbare Entscheidung). Gegenmaßnahme: Prompt verlangt immer genau ein Ergebnis, ein Zeitlimit von etwa 8 Minuten bis zur Eskalation und verbietet Änderungen unter `node_modules/`.
- **Dritter Lauf auf #75 (nach #92):** Der Agent schrieb nach rund 5 Minuten eine saubere Eskalation (`@nuxt/test-utils` 3.23.0 unterstützt Nuxt 4 nicht, `package.json:19`). Sie kam aber nie im PR an: `Target is "triggering" but not running in pull request context, skipping review comment creation`. `create-pull-request-review-comment` brauchte wie der Push `target: "*"`, weil es bei `workflow_run` keinen auslösenden PR gibt. Behoben in der Shared-Datei. Der zweite Lauf (16:28) endete vermutlich aus demselben Grund spurlos, das ist nicht geprüft. Da der Kommentar fehlte, kann auch der Zähler (Eskalation = `noop`) in diesen Läufen nicht gegriffen haben.
- **Vierter Lauf auf #75 (`48856072457`):** Der Agent meldete `report_incomplete` (gh-aw legte Issue #99 an, `conclusion`-Job rot, rund 45 AIC): 2 von 3 PR-Kommentaren seien "hidden by integrity policy". Das waren die eigenen Kommentare von `renovate-repair[bot]`. Ursache: `tools.github.min-integrity: approved` blendet sie aus, weil nur `renovate[bot]` in `trusted-users` stand. Der Kommentar-Zähler konnte dadurch nicht zuverlässig funktionieren. Behoben mit `renovate-repair[bot]` in `trusted-users`. Zuvor war ein Lauf (`48835749757`) durchgekommen, mit zwei `integrity_filter`-Treffern im Audit. Wirkung ungetestet.
- **Erste Eskalation im PR (#110, TypeScript 7, 2026-12-13):** Der Agent lief, prüfte selbst die Registry und schrieb einen Inline-Kommentar an `deployment/package.json:6`: `@pulumi/pulumi@3.280.0` verlangt `typescript < 7`, es gibt keine kompatible Version. Der PR blieb rot. Damit ist `target: "*"` für Kommentare belegt.
- **#75 (Nuxt 4) Ausgang:** Renovate mergte ihn am 2026-12-13 selbst, nachdem `ci` nach Nachbar-Updates grün war. Die Fixes des Agenten (zwei Läufe, zusammen rund 490 AIC) wurden durch Rebases verworfen. Der Zähler über Kommentare hat nie gegriffen, weil die Kommentare bis zum Fix von `trusted-users` ausgeblendet waren, ein Test über einen echten späteren Rebase steht aus.
- **Neu kompilieren:** Das passiert bisher nur von Hand (lokal, per PR im Konsumenten). Ein neues `v1` erreicht ein Repo erst nach `gh aw compile --approve`. Es gibt keinen Drift-Check.
- **Remote-Auflösung:** `@v1` für Import und Skill lösen sich im Konsumenten auf (Kompilieren ok, Laufzeit ok).
- `rebaseWhen: "conflicted"` verhindert nur Rebases wegen "behind", nicht bei echten Konflikten.

### Phase B2: `microservice-api-spring-boot` einbinden (zweites Repo, Stack `maven`)

Reihenfolge der weiteren Repos (Nutzer, 2026-12-16): zuerst `jonashackt/microservice-api-spring-boot` (Basis des Tutorials `github-agentic-workflows`, daraus wurde der Workflow entwickelt), danach nach Wahl `jonashackt/spring-boot-openapi-kong` und `jonashackt/spring-rabbitmq-messaging-microservices`. `spring-boot-vuejs` kommt ganz nach hinten (Phase C).

Befund vom 2026-12-16 (nachprüfen: `gh api repos/jonashackt/microservice-api-spring-boot/contents/.github/workflows`, `gh pr list -R jonashackt/microservice-api-spring-boot`, `gh api repos/jonashackt/microservice-api-spring-boot/rulesets`):
- Default-Branch `main`, öffentlich. Workflows: `build-publish.yml` (`on: [push]`, Jobs `build-and-test` mit JDK 21 und `mvn package --batch-mode --no-transfer-progress`, danach `publish-to-gh-container-registry` mit Paketo `pack build ... --publish` nach `ghcr.io/...:latest`), `deploy-manual.yml` und `undeploy-manual.yml` (nur `workflow_dispatch`, Pulumi gegen AWS Fargate). Dazu `deployment/` (Pulumi, Node 24) und `pom.xml`.
- **Verstoß gegen die Voraussetzung:** Der Publish-Job läuft auf jedem Push, also auch auf `renovate/**`. Er war bei sieben offenen Renovate-PRs `pass`, jeder Renovate-Branch überschreibt damit heute `:latest`.
- `main` ist **nicht geschützt** (keine Rulesets, `protected: false`).
- `renovate.json`: `config:base`, `automergeType: "branch"`, `major.automerge: false` (alter Stand, wie vorher im Nuxt-Repo).
- 10 offene Renovate-PRs (#103, #102, #101, #99, #98, #97, #96, #95, #91, #82). Rot bei `build-and-test`: **#95** (`actions/checkout` v7, Actions-Änderung, muss eskaliert werden), **#91** (Spring Boot 4, Migration, wohl eskalieren) und **#103** (`java-jdk` 21.0.13+100000002, Ursache offen). Die übrigen sind grün.

Entscheidung offen (Empfehlung zuerst): Wie wird der Publish-Job von den Branches getrennt? (a) `if: github.ref == 'refs/heads/main'` am Publish-Job, Workflow `build-publish` und Check `build-and-test` bleiben, wie im Tutorial (kleinste Änderung). (b) Neuer `ci`-Workflow wie im Nuxt-Repo, Publish nur auf `main` (einheitlicher, größerer Umbau).

Aufgaben (Variante a, Nutzer erledigt Credentials und UI selbst):
- [ ] Publish-Job auf `main` beschränken.
- [ ] Ruleset für `main`: Pflicht-Check `build-and-test`, Pull-Request-Pflicht (UI).
- [ ] `renovate.json`: `config:recommended`, `automerge: true`, `automergeType: "pr"`, `rebaseWhen: "conflicted"`, `gitIgnoredAuthors` (`367013718+renovate-repair[bot]@users.noreply.github.com`), `major`-Regel entfernen, `packageRules` mit `matchFileNames: ["deployment/**"]` und `automerge: false`.
- [ ] Optional: `tsc --noEmit` für `deployment/` wie im Nuxt-Repo (dafür `typescript` als devDependency in `deployment/`).
- [ ] Dünner Workflow `.github/workflows/renovate-repair.md`: `workflow_run.workflows: ["build-publish"]`, `stack: maven`, `build_cmd: mvn package --batch-mode --no-transfer-progress`, `app_description` nach `pom.xml` (Spring Boot-Version prüfen), `network.allowed: [java]`, `tools.bash: ["mvn:*"]`, `protected_excludes: ["/pom.xml"]`. Danach `gh aw compile --approve`.
- [ ] Secrets `GHAPP_PRIVATE_KEY` und `ANTHROPIC_API_KEY` setzen, App `renovate-repair` auf das Repo erweitern (Nutzer).
- [ ] Test an den roten PRs #95, #91, #103. Erwartet: #95 und #91 Eskalation per Inline-Kommentar, #103 Fix oder Eskalation.
- [ ] `skills/dependency-upgrade-repair/references/maven.md` nach den ersten echten Läufen korrigieren und das Wort "untested" entfernen oder präzisieren.

### Option, offen: Onboarding-Anleitung für einen Agenten

Ziel: Eine frische Claude-Session in einem fremden Repo soll vorschlagen und umsetzen können, was in diesem Plan für Nuxt und `microservice-api-spring-boot` von Hand erarbeitet wurde. Bewertung der Wege (Empfehlung: Doku als einzige Quelle, ein Satz in der README als Einstieg, später optional ein dünner Skill):
- **`docs/onboarding.md` (für Agent und Mensch), erreichbar per Raw-URL am Tag `v1`:** eine Quelle, kein Install, funktioniert mit jedem Agenten, versioniert über den Tag. Empfohlen.
- **Ein Satz in der README** ("Fetch <Raw-URL> and onboard this repo"): Einstieg ohne Setup, nur ein Prompt zum Einfügen.
- **Skill** (`/onboard-renovate-repair`, ausgeliefert als Plugin oder ins `~/.claude/skills`): löst automatisch aus, bequem für den Nutzer mit vielen Repos. Pflegeaufwand und Installation pro Rechner, deshalb nur als dünner Zeiger auf die Doku.
- **`AGENTS.md`/`CLAUDE.md` im Konsumenten:** nicht empfohlen, dauerhaftes Rauschen für eine einmalige Aufgabe, driftet.
- **`AGENTS.md`/`CLAUDE.md` in diesem Repo:** hilft nur bei der Arbeit an `renovate-repair` selbst, eine frische Session im Konsumenten liest es nicht.
Stand 2026-12-16: `docs/onboarding.md` geschrieben, die README verweist per Raw-URL am Branch `main` darauf (nicht am Tag `v1`, der Tag enthält die Datei nicht, solange er nicht versetzt wird). Der Abnahmetest unten steht aus. Skill bleibt optional und offen.
Abnahmetest: Eine frische Session ohne Kontext in `microservice-api-spring-boot` muss die vier Befunde oben finden (Publish auf jedem Push, ungeschützter `main`, alter `renovate.json`, rote PRs #95/#91/#103) und die Aufgabenliste von Phase B2 vorschlagen, ohne zu committen und ohne Credentials anzufassen.

### Phase C: später

`spring-boot-vuejs` (Stack `maven,npm`) bewusst ganz nach hinten, erst Basis und Backlog klären. Davor kommen die Repos aus Phase B2.

## Verifikation

1. Phase A: Das Tutorial-Repo bleibt unverändert, einen Vorher/Nachher-Vergleich gibt es nicht. Stattdessen muss `gh aw compile` im Konsumenten fehlerfrei durchlaufen, und die Lock-Datei muss die erwarteten Teile enthalten (Safe-Outputs mit `required-author: app/renovate`, `github-app`, Bash-Allowlist aus den Parametern). Ein echter Test braucht einen **roten Renovate-PR** (`required-author` verhindert Tests mit eigenen Branches), und den gibt es im Nuxt-Repo.
2. Phase B: Rebase-Checkbox auf einem roten PR setzen (z. B. #83 oder #82). Erwartet: `ci` rot → Reviewer-Run → Fix von `renovate-repair[bot]` → `ci` grün → Renovate mergt.
3. Nach Änderung der Shared-Datei: `gh aw update` im Zielrepo testen.

## Offene Punkte

- [x] Funktionieren Remote-Imports mit Array-Parametern und Remote-`skills:` bei einem persönlichen Account (Kompilieren und Laufzeit)? Ja, siehe Ergebnisse Phase B. Rückfall: feste Profile (`maven`, `npm`) als getrennte Import-Dateien.
- [ ] Funktioniert `gh aw update` für Repos eines persönlichen Accounts?
- [ ] Gibt es ein Limit für Agent-Läufe pro Tag in gh-aw? Sonst weckt jeder rote PR einen Lauf. Bekannt ist nur die tägliche AIC-Schranke (5000 laut Logs).
- [ ] Sind `package.json` und `package-lock.json` in `protected_excludes` vertretbar? Lockfile-Änderungen sind sensibler als `pom.xml`.
- [x] Ursache der roten Nuxt-PRs: Renovate scheiterte beim Lockfile-Update (`EALLOWREMOTE`), dazu Peer-Konflikte (happy-dom 21, Nuxt 4, TypeScript 7) und der rote Pulumi-Deploy (AWS-ACL-Fehler, ungeklärt, unabhängig vom Agenten).
- [ ] Bestätigung der übrigen Annahmen in der Entscheidungstabelle (Architektur, Client-ID in der Shared-Datei, ein generischer Skill, Sichtbarkeit öffentlich).
- [x] (Ja, siehe Ergebnisse Phase B) Lösen sich Remote-Imports und Remote-Skills aus einem **öffentlichen** Repo ohne Token auf, sowohl beim Kompilieren als auch zur Laufzeit im Konsumenten? Das ist die erste Prüfung nach dem Tag `v1`.
- [ ] Reichen `npm:*` und `node:*` als Bash-Allowlist, oder braucht der Build `npx`?
- [x] (weggelassen) Modus "andere PRs reviewen" (`pull_request: ready_for_review`) weglassen? Empfehlung ja, siehe Entscheidungstabelle.
- [x] (beides bleibt im dünnen Workflow, so läuft es) Sind `permissions:` und `timeout-minutes` wirklich nicht importierbar? Die Doku sagt es für `permissions` (nur geprüft), für `timeout-minutes` habe ich nichts gefunden. Beim ersten Kompilieren prüfen.
- [x] (erledigt, `automergeType` ist `"pr"`) Legt Renovate bei `automergeType: "branch"` einen PR an, sobald der Branch rot ist? Der Agent findet den PR über den Branch-Namen und braucht ihn. Am roten PR #83 oder #82 im Nuxt-Repo beobachten.

## Erwartungen und bekannte Warnungen

Erfahrungswerte aus dem Tutorial-Repo (Maven), im Nuxt-Repo zu bestätigen:
- Renovate reagiert etwa 2 Minuten nach dem Setzen der Rebase-Checkbox. Nach dem Fix des Agenten dauerte es rund 25 Minuten bis zum Automerge.
- Ein Fix kostet etwa 36 AIC. Die tägliche Schranke liegt laut Logs bei 5000 AIC. Läuft ein Agent-Run in einen Abbruch, fehlt die Abrechnung, und gh-aw nimmt pauschal 1000 AIC an.

Harmlose Meldungen, die keine Fehler sind:
- `Skill conflict (scope_collision)`: gleicher Skill liegt lokal und wird zusätzlich nach `.claude/skills` installiert. Mit Remote-Skill aus diesem Repo sollte das entfallen.
- Detection `ERR_VALIDATION ... .bundle (offline diff unavailable)`: die Detection prüft das Git-Bundle nicht, die `.patch`-Datei liegt daneben. Ob die Änderung darüber geprüft wird, ist nicht verifiziert.
- Compiler-Warnungen `engine.cooldown` und `privileged-checkout`: siehe Entscheidungstabelle.
- `Removed symbolic link before artifact upload`: Info des Artefakt-Uploads.

## Bekannte Fallstricke aus dieser Sitzung

- Der Compiler setzt zurück, was Renovate in Lock-Dateien ändert (`node-version`, `gh-aw-actions`). Nach `gh aw upgrade` und `gh aw compile` ist das normal. Nicht an Lock-Dateien von Hand arbeiten.
- Neue Secrets im Frontmatter brauchen `gh aw compile --approve`.
- Ein übersprungener Reviewer-Run (grüner Build) belegt dieselbe Concurrency-Gruppe und bricht den laufenden Agent-Run ab. Deshalb steht die `conclusion` des auslösenden Runs im Schlüssel. Diesen Schlüssel in der dünnen Datei beibehalten.
- `gh pr list` zeigt nur die neuesten PRs. Ältere offene PRs mit `gh pr view <nr>` prüfen.
- Pushes mit `GITHUB_TOKEN` starten keine Workflows. Mit dem App-Token starten sie `build-publish`, ohne leeren Commit.
- Die App braucht `Actions: read` und `Checks: read`, sonst scheitert der `conclusion`-Job.
- Die Import-Pfade (`jonashackt/renovate-repair/...@v1`) stehen in den Workflow- und Lock-Dateien aller Konsumenten. Den Repo-Namen deshalb nicht mehr ändern.
- Das Tutorial-Repo hat einen Concurrency-Schlüssel und ein `if:` für den Maven-Fall. Beides in den dünnen Workflow des Konsumenten übernehmen, nicht neu erfinden.
- [ ] Greift der Versuchszähler über Kommentare bei einem echten Rebase (z. B. #75)? Erwartet: höchstens 2 Läufe mit Commit, danach Eskalation, danach `noop`.
- [ ] Soll `timeout-minutes` für große Majors höher als 15 sein, oder soll der Agent bei Frameworks-Majors früher eskalieren? #75 lief 14:15 Minuten und 364 AIC.
- [ ] Endet der Agent nach der Prompt-Änderung immer mit Push, Kommentar oder `noop`? An einem roten Renovate-PR beobachten.
- [ ] **Option, vertagt:** Lesbares Agent-Transkript. Der Schritt `Execute Claude Code CLI` gibt Roh-JSON aus. Heute hilft `gh aw audit <run-id>` (Bericht mit Turns, Tokens, AIC, Tool-Aufrufen, Safe-Outputs) und der Ordner mit `agent-session.jsonl`, `agent-stdio.log`, `aw-prompts/prompt.txt`. Idee A: lokales Skript `tools/transcript.py`, das `agent-session.jsonl` in Markdown umwandelt (kein Risiko). Idee B: Post-Schritt in der Shared-Datei, der das Markdown an `$GITHUB_STEP_SUMMARY` hängt. Offen für B: gibt es ein importierbares `post-steps:`, unter welchem Pfad liegt die Session-Datei im Job, und wird das Transkript in einem öffentlichen Repo ausreichend von Secrets bereinigt?
- [ ] **Option, vertagt:** Kosten senken. Der Audit von Lauf `48835749757` (Nuxt 4, 55 Turns, 3,27 Mio Tokens, rund 124 AIC) nennt rund 96 % der Turns als Datensammeln, das sich per Frontmatter-`steps:` (vor dem Agenten, Ausgabe nach `/tmp/gh-aw/agent/`) deterministisch erledigen ließe, zum Beispiel Versions-Lookups und der Build-Log.
- [ ] **Drift-Check für Lock-Dateien:** Nichts prüft, ob die Lock-Datei im Konsumenten zum aktuellen `v1` passt. Optionen: Compile-Prüfung in der CI des Konsumenten (rot bei Diff), ein zeitgesteuerter Workflow, der neu kompiliert und einen PR öffnet (braucht Schreibrechte), oder `gh aw update` / Org-Rollout. Bei einem Repo von Hand vertretbar, spätestens beim zweiten Repo klären.
- [ ] Haben `npx`-Aufrufe des Agenten (`npx vitest run ...`) funktioniert oder wurden sie von der Bash-Allowlist abgelehnt? Im Audit von Lauf `48835749757` taucht `npx` auf.
- [ ] **Option, vertagt:** Renovate soll die Version von `renovate-repair` im Konsumenten selbst aktualisieren. Voraussetzungen und Idee: (1) Unveränderliche Tags (`v1.0.1`, `v1.1.0`, ...) statt des beweglichen `v1`, sonst sieht Renovate kein Update. (2) Ein regex-Manager (`customManagers`) in `renovate.json`, der die Referenzen `jonashackt/renovate-repair/...@<tag>` im dünnen Workflow bumpt. (3) Die Lock-Datei und der Import-Cache müssen danach neu kompiliert werden, das kann Renovate nicht selbst. Dafür ein kleiner deterministischer Workflow (kein Agent) auf `renovate/**`, der `gh aw compile --approve` ausführt und das Ergebnis mit dem App-Token pusht. Der Agent darf `.github/` nie anfassen. Als Nebeneffekt könnte ein Compile-Check in `ci` Drift erkennen. Preis: ein weiterer Workflow mit Schreibrechten pro Repo. Lohnt sich ab dem zweiten oder dritten Repo, vorher von Hand. Hängt mit dem Drift-Check weiter oben zusammen.
