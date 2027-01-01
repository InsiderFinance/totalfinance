# TotalFinance implementation order

> **Status: authoritative sequence for remaining work.** This document owns only ordering and
> completion dependencies. Detailed API and acceptance requirements stay in the linked specifications.
> If another document calls a different phase "current," this sequence wins until that document is
> synchronized.

### Active: trade costs, position odds, regimes and return statistics (2027-01-01)

The maintainer authorized comparing the library with a public Python library of trading formulas and
building the useful calculations that were missing. Two pull requests, in this order:

1. [Trade costs, market-maker quotes and position odds](./specs/trade-costs-and-position-odds.md):
   `implementationShortfall`, `gammaThetaBreakeven`, `riskOfRuin` and `marketMakingQuotes`.
2. [Regimes and return statistics](./specs/regimes-and-return-statistics.md): `fitMarketRegimes`,
   `marketRegimeProbabilities`, `garchConditionalVariance` and `autocorrelationAdjustedSharpe`.

Each is built from its original source and tested against values produced outside TotalFinance. No
merge, version bump, publication or deployment is authorized.

- [ ] Trade costs and position odds: source, tests, guide and regenerated artifacts.
- [ ] Regimes and return statistics: specification, source, tests and regenerated artifacts.
- [ ] Review and hosted CI.

### Active: American options with dated dividends, and touch probability (2026-12-29)

The maintainer authorized fixing [issue #50](https://github.com/InsiderFinance/totalfinance/issues/50)
and [issue #15](https://github.com/InsiderFinance/totalfinance/issues/15). With a dividend dated before
expiry, every American engine tested early exercise against the stock price less that dividend, so a
call was never exercised before an ex-date and a deep in-the-money put was exercised too early. The
engines keep the escrowed-dividend model and now exercise at the real stock price. The closed forms
have no date at which to test exercise, so they price those contracts on a small finite-difference
grid, disclosed as `diagnostics.method`. European and undated prices are unchanged. The touch
probability returned NaN when the drift dwarfed the volatility; it is evaluated in log space. One PR
for review. No merge, version bump, publication or deployment is authorized.

- [x] Pricing, Greeks and tests against an independent reference tree, for every American engine.
- [x] Touch probability in both packages that compute it.
- [ ] Review and hosted CI.

### Active: gamma walls on each side of spot and directional zero gamma (2026-12-10)

The maintainer directed a change to what `exposure().levels()` reports. The call wall is the strike
above spot where |call GEX| most exceeds |put GEX|; the put wall is the strike below spot where |put
GEX| most exceeds |call GEX|; zero gamma is the price nearest spot where net GEX turns from negative
below to positive above, within 50% of spot unless the caller passes `zeroGammaRange`. The previous
walls were often one strike for both, or on the wrong side of spot. `gammaWalls` and
`zeroGammaLevels` export the same selections for exposures the caller already has. No merge, version
bump, publication or deployment is authorized.

- [x] Selection, tests, documentation and regenerated artifacts on a local branch.
- [ ] Review and hosted CI.

### Supplied-data technical-analysis coverage (2026-12-01)

The [remaining calculations and SDK coverage contract](./specs/ta-supplied-data-coverage.md) extends the named studies in the same review.

### Named technical studies and chart evidence (2026-12-01)

The maintainer selected the library calculations from the TAAPI gap review. The
[implementation contract](./specs/technical-analysis-patterns-and-studies.md) covers supplied-data
studies, timestamped pattern and level evidence, compatibility mappings and public SDK verification.

### Active: Bjerksund–Stensland low-volatility stability (2026-11-24)

The maintainer authorized a bounded source fix for [issue #37](https://github.com/InsiderFinance/totalfinance/issues/37).
For valid low-volatility inputs, both Bjerksund–Stensland forms return NaN prices (refused by the
postcondition) or NaN Greeks, because a reflection power overflows while its normal tail underflows.
Follow the [stability contract](./specs/bjerksund-stensland-stability.md): stable evaluation of the
published formulas at the source, with independent high-precision evidence. A later maintainer task
widened the same PR. The closed-form American approximations (and the digital closed form) get
scale-aware finite-difference bumps, capped at a hundredth of each coordinate's natural scale, because
the fixed spot bump was wider than short-expiry distributions. Lattice, PDE, Monte-Carlo and
shift-mode engines keep their reference bumps, and the lattice and PDE engines their central
stencils. The closed forms difference on the exercise branch that holds the base point. Model, floor, existing
postconditions, units, explicit step controls and the public surface stay unchanged. One PR for
review. No merge, version bump, publication or deployment is authorized.

### Active: LIB-04 centered-moment repairs and SDK 0.1.6 release (2026-11-19)

The maintainer authorized fixing LIB-04 (an overstated Monte Carlo standard error, reproduced in
published 0.1.3–0.1.5) and other statistics using the same one-pass `Σx² − n·mean²` formula, then
instructed "get this release ready and release", then "with all the fixes that we have found
and then ship": the third PBO review's tie and sub-resolution findings are fixed before release.
The options Monte Carlo estimator was already repaired on main by `e6f088c` and `2744716`.
Release scope follows the 0.1.5 path: version the SDK/MCP pair once to unused 0.1.6, publish only
the SDK through the GitHub Release workflow, and deploy no site.

- [x] LIB-04: `Position.monteCarloProbability()` accumulates the P&L spread as Welford centered
      moments around the first path. Both failing seeds match the exact reference within 1e-7
      (observed ≈1e-15); the cash-offset, ordinary-put and true-zero controls hold.
- [x] Technical-analysis `covariance`, `rSquared`, `rollingRegression`, `correl`, `beta` and `cti`
      use two-pass centered moments around the first window value; flat windows are exactly
      degenerate.
- [x] Correlations (`correl`, `cti`) stay within [−1, 1] and `rSquared` at most 1 under rounding.
- [x] `probabilityOfBacktestOverfitting` ranks exactly: exact integer block sums of x and x² and
      cross-multiplied Sharpe comparisons. Constant stretches score 0 at every return level, equal
      return distributions tie in any within-block order, and returns a few representable steps
      apart match an exact-arithmetic oracle. About 0.6 s (from 0.2 s) for 12,870 splits × 200
      configurations × 2,520 rows; the umbrella cap rises 715.5 → 716 KiB from measurement.
- [x] Review repairs: a flat stretch after a spike no longer flips PBO from 0 to 1, a perfect
      two-point correlation no longer returns 1.0000000000000002, equal-distribution ties no longer
      report PBO 1, sub-resolution returns no longer misrank, and PBO reads each return once (a
      changing accessor threw an untyped RangeError between validation and conversion).
- [x] Package regressions, the first-touch and packed-consumer numerical journeys, the original
      repro with `--assert` against a freshly packed SDK, and byte-stable clean regeneration.
- [x] Recheck the registry, tags and releases (latest 0.1.5; 0.1.6 unused), version the pair to
      0.1.6 once, synchronize publication metadata and the lockfile, and regenerate artifacts.
- R4 (post-commit): exact-head PR fast and full gates, authorized merge, exact full main PUSH gate.
- R5 (publication): normal `totalfinance-v0.1.6` GitHub Release at the verified merge commit;
  the workflow's independent verification, SDK-only OIDC publication and public smoke; then
  independent registry, integrity and provenance checks. PR and Release own the receipts.

### Active: SDK 0.1.5 and npm README publication (2026-11-16)

The maintainer authorized completing 0.1.5 through the established GitHub Actions trusted-publishing workflow, including the necessary release PR/merge and SDK npm publication. Follow [R1–R5](./specs/release-0.1.5-readme.md). The release starts at fetched main 3e56ad6, after PR #26 merged; the source-only/unpublished SDK connector wording is updated for this cut while the InsiderFinance provider/API remains private. Preserve the polished README and use verified public documentation targets. Keep optional MCP/source metadata coherent but publish only the SDK. No unmerged PR #12, site deployment, API/staging reads or paper-store actions.

The connector checkpoints below preserve their original source/review history. PR #26 is now merged; their earlier draft/unmerged and unreleased-SDK statements do not describe current main. Connected-provider/App acceptance remains separate from this SDK release. SDK 0.1.4 was already published at e588c9c through the successful GitHub release workflow; its old preparation paragraphs below are historical.

C5 current checkpoint (2026-11-12): maintainer authorized author-contract/resume/quality revision.
[Approved C5 contract](./specs/community-connector-c5-author-contract.md) was changes_requested at6f3fdd6; revised written binding/resume/
projection/negotiation/temporal corrections were approved at467a9ed before runtime. Implementation and independent packed proofs are in progress. New isolated branch is based on accepted3bc356f;
main23fbf06/3555f93 and current71ffb42 site/sidebar/header/navigation/deployment-doc changes are integrated (inherited0.1.4). The bounded cursor repair at7b24305 was independently accepted fdfb464b after exact-head FAST8/FULL23 green; that is accepted SOURCE evidence, not certification of this new docs-only merge head. SDK source fingerprint and packed artifact identity remain unchanged. The only generated merge conflict is recreated from combined authored sources. C4 and earlier green receipts remain
historical evidence, not C5 acceptance. Feature in_progress, PR26 draft/unmerged.

- [x] Read current task, independent second-provider review/probes and existing contracts.
- [x] Draft examples, protocol ownership, limits, safe errors, timestamps, resume and quality choices.
- [x] C5 technical re-review approved467a9ed (872db889) before runtime changes.
- [x] Scoped source/installed proof and [exact measured budget](./reviews/community-connectors-c5-budget-2026-11-12.md) approved45c974dc; three required mutable-control/input/cross-copy corrections pass. Whole34/34 and installed54/54 fit ONLY reviewed limits. Final integration/public/generated/hosted acceptance remains pending.
- [x] Source-final affected generation aligns actual inherited0.1.4 inputs: defective0, naming unresolved0, fixture join1343; source/type/API/public checks pass.
- [x] Clean committed-source no-key recipe, all86 reference cases, independent author/starter, primary119.5,236 packed checks and approved whole/installed bounds pass; [local receipts](./reviews/community-connectors-c5-closure-2026-11-12.md).
- [x] ca176773 bounded continuation preflight precedes canonical copying; cycle/accessor/work-limit controls refuse with zero source calls, while mutation/cross-copy laws pass against fresh packs.
- [x] Bounded repair7b24305 exact-head FAST43309751937/FULL43309736347 and coordinator acceptance; source/provider/packed receipts retained.
- [x] Integrate current main71ffb42 in this C5 tree and regenerate its sole docs-inventory conflict; source/artifact inputs unchanged; [integration record](./reviews/community-connectors-c5-integration-2026-11-12.md).
- [x] Integrated041d355 exact-head FAST43313012020/FULL43312996666 and independent coordinator acceptance; later maintainer/connected-agent/App acceptance separate.
- [ ] November16 maintainer-requested README private-preview clarification: docs only, source/financial contracts/caps unchanged; fresh current-head checks and final outcomes recorded in task/PR metadata.

C4 current checkpoint (2026-11-11): corrected source and exact revised eight caps approved under
request ae690e3f. Ordered generation from the integrated0.1.3 source reports zero measured defects,
7,971 public paths and43,849 naming identities/zero unresolved. Final public/packed/guide verification passes at source6162130;
[local receipts](./reviews/community-connectors-c4-closure-2026-11-11.md) record exact packs/caps.
Fresh final-head fast/full hosted verification remains required. PR26 remains draft; earlier reports/checks are historical. Feature
in_progress; no merge/release/connected acceptance.

### Active connector review repairs (2026-11-11)

The independent first-consumer review supersedes the earlier no-blocker C3 acceptance. Preserve
that acceptance and e5 green receipts as history. The maintainer authorized the corrections.
The [C4 addendum](./specs/community-connector-c4-review-updates.md) defines adjustment/identity,
safe diagnostics, natural author typing, premium policy and no-key onboarding. Coordinator
technical review approved the bounded runtime repairs at d6cc42b (a55531a4), with recorded packaging/diagnostic corrections. Feature stays in progress, PR26 draft.

- [x] Read current task, prior specs and complete public independent evidence in a new isolated tree.
- [x] Fetch main ca122ab; attempt integration and identify authored/derived conflicts (not completed).
- [x] Coordinator C4 contract review and committed main integration preserving 0.1.3/upstream proof.
- [x] C4 runtime/author/starter repairs, source/generated/static and fresh installed/whole budget proofs.
- [ ] Fresh exact-head fast/full hosted proof; attach final tested head/results to draft PR26 and Ri task.

### Active community connector foundation (2026-11-02)

The maintainer agreed to community-owned independent provider packages. The next feature is the
bounded Stage 6 C0/C1 lane in
[community-connector-foundation.md](./specs/community-connector-foundation.md): the public query
contract, compatibility kit/fixture and an externally installed InsiderFinance provider for price
bars and option-chain research. Broad provider inventories remain possible community work.

- [x] Start from fetched `origin/main` `d50b401ee237006c75c76ef90784e5dcde1439a3`, including merged
      repair PR #25, in an isolated Ri-owned worktree.
- [x] C0: write the decision-complete proposal against existing public types and inspected REST
      source; exact paths, package metadata, time/error/pagination semantics and proof plan are defined.
- [x] C0 technical review approved at `9815f73567ddf235fca7e94d8ee560c1e6bed42a` before new public implementation.
- [x] C1.1–C1.4 offline: implement the narrow contract, fixture/shared kit and independent provider;
      prove packed installation against the public SDK and synthetic HTTP mappings. See the
      [implementation receipts](./reviews/community-connectors-c1-2026-11-02.md).
- [x] Review correction: retain original bounds/filters on every provider continuation; repeat
      corrected tarball installation and unchanged whole/installed bundle gates. Exact source,
      independent review and artifact receipts are in the implementation record.
- [x] C1 exact-head hosted fast/full checks and technical implementation review at `b5c3c83`; no merge authority.
- [x] C2 technical spec review approved at `e1e5a910`, with direct defineDataProvider(source).
- [x] C2 SDK-first implementation and fresh installed/public/generated/bundle proofs; see
      the [approved consumer-view spec](./specs/community-connector-c2-integration.md). Earlier
      rejection remains in the review history; no 10/10 or connected acceptance is inferred.
- [x] C2 final offline acceptance and exact-head fast/full hosted results at `71da9d1`; draft PR26, no merge.
- [x] C3: technical approval at `f6c99cf` via request3fa03c0a of the [connection/window spec](./specs/community-connector-c3-connection.md)
      before runtime work; preserve the maintainer-approved root data.connect → priceBars → existing SMA example.
- [x] C3 implementation/installed/public/generated/bundle proof at source `35a4285`; see the [final local record](./reviews/community-connectors-c3-2026-11-02.md).
- [ ] C3 fresh exact-head fast/full hosted proof and coordinator review; draft PR26, no merge.
- [x] C3 measured budget approved via requeste2fef6ff: [root/new-data and separate narrow taxonomy evidence](./reviews/community-connectors-c3-budget-2026-11-02.md); approved caps applied; final remeasurement remains required.
- [ ] Later: separately configured/budgeted staging verification, installed-connector agent glue,
      actual paper-journey and MCP App acceptance.

The feature is in progress. C0/C1 history and immutable heads remain in the Ri task and C1 record.
C2 was completed by the coordinator after recovery: SDK `71da9d1fb674932f5fc21a780039aeccd9186d6b`
and provider `075d5951d096828fd8eef01e40d8361359281eca`, with 546 local SDK cases and 83 provider
cases locally and installed. Exact-head [fast8](https://github.com/InsiderFinance/totalfinance/actions/runs/41542589873)
and [full23](https://github.com/InsiderFinance/totalfinance/actions/runs/41542644979) passed. The
[implementation record](./reviews/community-connectors-c2-2026-11-02.md) retains source/artifact history;
the Ri task records final hosted receipts. Those checks certify C2, not C3 or consumer10/10 acceptance.
The maintainer approved the complete TotalFinance-owned connection example; C3 is now **approved for bounded offline implementation**, with a measured budget checkpoint
in a new isolated branch based exactly on that green head. Its [review evidence](./reviews/community-connectors-c3-spec-2026-11-02.md)
records decisions and documentation checks. Reviewed C1/C2 trees remain unchanged. C3 may fast-forward draft PR26 only after its final local proofs; hosted results must certify the new head.
The prior staging allowance is
exhausted; no new reads, grants, keys or active paper-store changes are authorized here. API-01 stays
with its separate app/API task. Publication, release versions, remote-repository creation, deployment
and live execution remain outside scope. The full post-PR-25 main run
[41504979418](https://github.com/InsiderFinance/totalfinance/actions/runs/41504979418) was verified
completed successfully at `d50b401ee237006c75c76ef90784e5dcde1439a3` on November 2; future landing
still requires current-head checks and review. No feature merge is authorized by that receipt.

### Active: numerical correctness repairs and authorized 0.1.4 release (2026-11-12)

The maintainer authorized the nine numerical repairs, reviewed PR #32 through three rounds and now instructed “Perform the rlease through github.” Follow [the scoped contract](./specs/numerical-correctness-16-24.md), V1–V4, for totalfinance-v0.1.4. S1–S7 passed at c406bca with all eight required fast and 23 full hosted jobs. That evidence is historical for the new version/documentation commit: obtain fresh exact-head fast/full gates, merge #32, require full main CI, then use the existing SDK-only GitHub Release workflow and its independent release repeats. The PR and Release own the exact candidate SHA and publication receipts.

The original repair baseline is main ca122ab; published SDK 0.1.3 reproduces the symptoms. Current local numerical evidence includes 3,208 affected tests plus the expanded 70-case matrix, 229 packed consumers and 258 integration/contract checks. Main-relative batch/IRR performance costs and measured bundle growth are accepted for this correctness patch and disclosed in the release notes. Fix the no_bracket documentation overclaim during preparation. SDK/MCP distribution metadata remains coherent at 0.1.4, while only the SDK is published. Draft #26, performance #12, provider work, site deployment and app/paper-store actions remain separate.

### Completed site follow-up: homepage npm link (2026-11-19)

The [homepage npm link](./specs/homepage-and-docs-routing.md#homepage-npm-link-2026-11-19) appears
beneath the install command, reusing the shared public package URL. Library/static site builds,
the exported anchor check and all 15 existing built-site tests pass locally, along with
changed-source lint/format checks.

### Active site follow-up: Google Analytics on the marketing homepage (2026-11-19)

Follow [A1–A3](./specs/homepage-and-docs-routing.md#google-analytics-on-the-marketing-homepage-2026-11-19)
for the GA4 tag on the standalone TotalFinance homepage. A1–A2 passed locally. Maintainer approval
is required for deployment, followed by the live GA4 Realtime check in A3.

### Completed bounded site work: recover the original homepage and branding (2026-11-12)

Public-link follow-up locally complete: [P1–P2](./specs/homepage-and-docs-routing.md) point the homepage's
docs entry points to InsiderFinance production, as requested. Staging's proxy works; the production
route currently returns 404 pending the separately authorized InsiderFinance release. Keep the
source docs mount, calculations, layout and canonical metadata unchanged.
The build, 202 site tests, 30 documentation checks, site types and changed-source lint pass.
Rendered homepage anchors all use InsiderFinance for docs; in-docs navigation remains local.

Chrome follow-up locally complete: [N1–N3](./specs/homepage-and-docs-routing.md) remove duplicate sidebar
branding, group version/GitHub/npm, and label the shared docs link View Docs. The shared
`/docs/totalfinance` mount is retained; the deployment guide explains why and uses the canonical
source host in its proxy example. No InsiderFinance application or deployment settings change.
The static build, 202 site tests, 30 documentation checks, site types and changed-source lint pass;
documentation regeneration leaves the inventory unchanged.

Presentation follow-up locally complete: [U1–U4](./specs/homepage-and-docs-routing.md) cover the finance headline,
removing Discord, an always-expanded Library list, neutral code panels, clearer full-reference
links and README links to the upcoming InsiderFinance docs with a linked credit. Generated reference
coverage is complete by export path; the ported authored guides/examples have less depth. This pass
improves presentation/discovery and verifies the LLM artifacts, rather than claiming new tutorials.
The build, 202 site tests, 42 documentation/example checks, site types and changed-source lint pass;
the 197-entry-point/6,967-export-path reference and both LLM artifacts remain intact.

Current clarification: the actual original marketing frontend was found as uncommitted work in
`totalfinance-24287e`, with the hero “The complete quant library for TypeScript and AI agents.”
Follow M1–M5 in [the current correction](./specs/homepage-and-docs-routing.md), recovering that
original Next.js/Fumadocs frontend and its separate dependency lockfile, applying only branding
and the requested removal of prominent release-status wording, and keeping the root homepage and
mounted documentation functional. The workbench restoration below was the wrong interpretation.
The [original frontend contract](./specs/developer-docs-v2.md) is retained with its historical receipts;
fresh integration and hosted verification are required for this recovery.

M1–M4 are locally verified: original marketing body/layout parity (minus status/brand changes),
the static export and version snapshot, 198 site tests with a final 13-test routing recheck,
75 documentation/import checks, all 40 copied examples against installed packages, root/site types
and changed-source lint. Documentation regeneration: 248 surfaces, zero findings. M5 owns the
exact-head hosted run and corrected public-page review; do not infer those from local results.

M5 completed: `3c7f1a4` passed all 23 full hosted jobs before landing and on main; the original
marketing homepage is live at `https://www.totalfinance.io/` with the supplied branding and no
development banner. Public light/dark, calculator, docs navigation, skip-link and HTTP/404 checks
pass. Follow-up `9ac5181` fixes the remaining control accents and docs-MCP Node startup; its emitted
ESM regression, hosted-entrypoint tests and production initialization/search pass. The controlling
correction records exact run URLs and review limits. Publication, DNS and the InsiderFinance app
remain separate; the older restoration records below are historical.

The maintainer rejected the replacement marketing homepage in `7c1e932` and requested the original
landing page from before the docs separation, changing only the logo and brand colors. The
[controlling correction](./specs/homepage-and-docs-routing.md) owns R1–R4: restore the original
task-first content and shared layout at `/`, remove the new marketing renderer/CSS, and retain the
docs mount and previously requested brand assets. InsiderFinance's future `/totalfinance` page,
rewrite, deployment and release actions remain separate. R1–R4 are locally verified against the
pre-change source: exact homepage body, logo-only layout change, color/logo-only stylesheet changes,
site build/typecheck, 82 site tests and 30 documentation tests pass. Earlier H1–H3 evidence in the
contract is historical; H4's rendered-site review remains open because Ri's browser refuses loopback URLs.
The numerical/release work retains its own scope and verification records.

README follow-up locally complete (2026-11-12): the maintainer requested prominent npm/homepage/docs
links, a clearer open-source introduction and removal of repeated version hedging. The root README
now has branding, badges, a direct quickstart, feature overview and concise agent setup. GitHub About
links to `https://totalfinance.io` and describes the toolkit. The later U1–U4 follow-up points README
docs links at the upcoming InsiderFinance host, as explicitly requested. All 33 focused documentation/example
tests, 15 local-link checks and eight public URL/asset checks pass. Documentation regeneration has
zero findings and no inventory drift; distribution assembly copies the updated README with absolute
repository links. No package publication, version bump or manual site deployment occurred.

Branding/deployment handoff amendment (2026-11-12), in the same contract: supplied-artwork reference,
editable SVG recreation, favicon/Apple/social exports, homepage/docs metadata, static Vercel config,
exact-runtime build wrapper and [numbered deployment guide](./runbooks/deploy-totalfinance-site.md).
Both wrapper commands, site typecheck/lint and 82 site tests pass locally. No hosted project, DNS,
InsiderFinance app, package version or publication change is made; H4 remains a hosted-preview review.

### Completed: GitHub Release → SDK publication (2026-11-11)

SDK 0.1.3 is public; main `ca122ab` and the original release run are green. The paragraphs below preserve the initial preparation scope and its bounded production follow-up.

Bounded production follow-up G7 (2026-11-11): PR #29 is merged at `59a2833`; full main CI and both
release coverage passes succeeded. npm accepted the authorized SDK 0.1.3 upload with signed
provenance, but the immediate registry readback failed while npm processed it. Add a bounded,
read-only readiness wait under the same [contract](./specs/github-release-npm.md#g7-accepted-uploads-awaiting-npm-processing-2026-11-11).
Recover the current release from its retained original run; never rebuild, retag or republish it.
SDK 0.1.3 is now public and its original run's verified resume/consumer smoke is green. The release
and [issue #30](https://github.com/InsiderFinance/totalfinance/issues/30)/active follow-up PR own
actual current verification and npm readiness receipts. No SDK bytes/version or tag is changed.

The maintainer wants GitHub Release publication to replace local npm commands. Follow the
[scoped release automation contract](./specs/github-release-npm.md), G1–G6. This prepares one review
PR, preserving SDK-only publication, exact-commit full verification and explicit npm/GitHub setup.
Tracked in [issue #28](https://github.com/InsiderFinance/totalfinance/issues/28) and
[PR #29](https://github.com/InsiderFinance/totalfinance/pull/29). G1–G5 implementation/local verification
is complete; G6 exact-head fast/full hosted status and receipts are owned by that PR.
Publication stays disabled. No npm upload, version bump, optional MCP publication, deployment or
draft #26 change is part of preparation.

### Completed: compatible dogfood improvements and 0.1.x preparation (2026-11-10)

PR #27 merged at `fa2f78d49881de5d7eaf125b261152e7eb29b44c`; its full main CI passed in
[run 42927388893](https://github.com/InsiderFinance/totalfinance/actions/runs/42927388893).
The release remains unpublished. The paragraphs below retain the original authorized scope and
candidate verification history.

The maintainer authorized one review PR containing the worthwhile compatible dogfood batch and
next unused 0.1.x metadata (expected 0.1.3), without merge, publication or deployment. The
[scoped contract and checklist](./specs/dogfood-0.1.x.md) controls S1–S9. The original batch is implemented; the authorized review follow-up F1–F6 is active and reopens
exact-head release verification. Remaining ratio families (market multiples and average-balance/
other narrow-fact inputs) need a separate decision-complete contract preserving timing, scaling and
correspondence; they are not claimed implemented by this batch. Exact
candidate release verification is recorded in [PR #27](https://github.com/InsiderFinance/totalfinance/pull/27); its current head and full
receipts are authoritative, and a fast PR check is not a release receipt. Draft #26 and unmerged #12 remain separate; no provider or
paper-experiment changes are authorized. Main d50b401 already contains LIB-01/02/03 repairs.

### Immediate dogfood correctness repairs (2026-11-02)

The maintainer authorized LIB-01 → LIB-03 → LIB-02 from the
[public agent feedback](./reviews/agent-dogfood-2026-10-28.md), preserving its original observations.
This bounded batch precedes further connected-agent expansion; API-01 belongs to the separate
InsiderFinance API task, and broader DX/data proposals remain follow-ups.

- [x] LIB-01: use supplied classification for held instruments; ledger currency, multiplier and contract terms remain authoritative.
- [x] LIB-03: align plan-scoped joins and diagnostics; preserve source-wide orphan detection.
- [x] LIB-02: report newly folded events, including zero on replay, without changing economic deduplication or the public output shape.
- [x] Verify targeted trade/workflow/transport, generated-contract, bundle and installed-consumer evidence; attach exact receipts in the repair record.

Fetched `origin/main` is `b678363441c80a0c84be58791ec3df2bd03cf1c0`. All three defects reproduce there
in permanent source tests and freshly packed public SDK tests. The [repair verification record](./reviews/dogfood-repair-2026-11-02.md) records local receipts.
Current-head hosted checks, review and connected-agent retesting remain separate evidence; no active paper store mutation or release action is authorized.

**Bounded follow-up locally complete (2026-10-12), implementation
`50f87aca2570c0f6ec51f0f5883d31eaf41790a8`:** PL6 in
[reference-price level conversion](./specs/reference-price-level-conversion.md) adds sixteen named
three-price helpers (eight futures/cash-index ↔ ETF pairs) and makes generic descriptive units
optional. It preserves caller-supplied references and the shared calculation; no data lookup or
fixed market ratio. The spec records 1,548 focused tests, 137 contract/naming tests, installed
Node/browser/tree-shaking checks and synchronized artifacts. Next: final-head fast/full hosted
checks and maintainer review in PR #14; no further implementation slice, merge or publication is
authorized by this follow-up. The PR owns the exact final-head check receipts.

**Earlier bounded addition and review repairs locally complete (2026-10-12):**
[reference-price level conversion](./specs/reference-price-level-conversion.md), tracked in
[issue #13](https://github.com/InsiderFinance/totalfinance/issues/13) and
[PR #14](https://github.com/InsiderFinance/totalfinance/pull/14). PL1–PL4 at
`f5beceb3b325d4763313b1019bfb904eb3033b89` implement one
provider-free valuation facade for explicit references or a directed ratio, initially serving
ES/SPY and NQ/QQQ. Clean regeneration, full local CI (586 files / 13,295 tests plus 80 site tests),
standalone API checks and an independent coverage repeat pass at that revision. PL5 at
`ac6142d85634d84ffb47534cd08590c9cbce025d` fixes extreme-range false refusals and keeps teaching
examples in the selected method. Focused valuation/bundle checks (182 tests), installed Node/browser
consumers (3), boundary sweeps (1,104), types, lint, API reports and ordered regeneration pass.
The spec records both revisions' separate evidence; the public API is unchanged by PL5.
Final-head hosted checks, the full
hosted workflow for the bounded enforcement records and maintainer review remain landing gates;
application pages, adjacent calculators, release versions, publication and deployment are separate.

**Bounded regeneration performance follow-up — complete (2026-10-06), implementation `51599ae`:**
the [profiling and verification record](./specs/regeneration-performance.md) closes the maintainer-approved
PR #8 optimization. Local tests and clean regeneration pass; exact-source hosted fast and full runs
pass (23/23 full jobs), preserving calculation/API evidence and every verification gate. It does not
reopen core-library work or authorize merging or publishing. Later documentation-closeout receipts
remain with the PR's current-head checks.

**September review repairs — locally verified complete:**
[`R01–R14 and their evidence`](./specs/review-september-2026-repairs.md) passed the local source,
static/API, and full-coverage gates on `dccfce53` plus the repair changes. This records local
verification of the repair revision, not a hosted-matrix result or publication authority.
**MCP and the task-first public developer site — implemented; local automated gates green.** Follow
[`mcp-and-public-docs-experience.md`](./specs/mcp-and-public-docs-experience.md) for this bounded
pre-publication experience slice and its acceptance evidence (initial local verification on
`94fb7f5f`; committed and integrated over release refresh `b978b767` in `768393eb`). It improves discovery, worker jobs,
public reference, runnable learning journeys, release-matched examples, and agent evaluation;
it does not reopen the completed core stages or authorize data-provider/live-broker work.

**Core handoff: dogfooding-driven library value is implemented and locally green.**
[The completed follow-on tracker](./specs/dogfooding-library-value.md) records supplied-Greek
exposure, chain health, semantic metric comparison/replay and the repaired sector-performance APIs.
Full CI and byte-stable regeneration passed on `c993367d` (11,488 library tests) and the combined
sector revision `d81a0db5` (11,897), plus 38 site tests each. The closeout changes only tracking prose.
PR #336 is integrated into PR #303 at merge commit `fc46353b` (2026-09-08), preserving the
search repair at `cec30b61`. The maintainer explicitly authorized this integration while hosted
checks remained red; that decision does not waive the hosted matrix for release.

### Bounded consumer-requested addition (2026-09-25)

**Bounded addition locally complete (2026-10-06):** the additive
[disclosed holding partition comparison](./specs/disclosed-holding-partitions.md), HP1–HP5,
is implemented and independently verified at `612fed23e094c7468d9398ebb1e9edb644af8904`.
Full CI and an independent coverage repeat passed 579 library files / 12,852 tests plus 80 site
tests; separate API checks and clean committed regeneration passed. The linked spec records the
verification and the earlier unsuccessful RPC-timeout attempt. Existing v1 calculation sources,
published contracts and release metadata are preserved. This adds provider-free calculation;
the consumer owns its separate offline handoff. Final-head hosted checks remain required before
[PR #11](https://github.com/InsiderFinance/totalfinance/pull/11) merges. No npm publication is authorized.

**Review follow-up complete (2026-10-07):** HP6 in the same partition spec is implemented and
independently verified at `3a75fd0fd9d575768a8b91b2ef38268c9c4d9449`: caller-attestation guidance,
the task-first guide and 349 permanent regression tests. Full local CI passed 580 library files /
13,201 tests plus 80 site tests; standalone API checks, the hosted Node 22.13/24/26 full-CI matrix,
clean regeneration and the package rehearsal passed. The spec retains exact receipts. Calculation,
request shape, provider boundary and release scope are unchanged. The next step is consumer-owned
integration verification against the caller checklist, not another library redesign. Final-head
hosted checks, merge and npm publication remain separate gates.

The FMP rebuild consumer authorizes the independent provider-free
[disclosed holdings comparison](./specs/disclosed-holdings.md). **DH1–DH7 implementation and review
verification complete (2026-10-02) @ `69b9ef92094f16b5f4fa881229b586ecb1c3f67e`.** This includes
literal value scales, typed review codes, structured policy reporting and integration with current
main. Local full CI and an independent hosted Node 22.13.0 full-coverage repeat each passed
577 files / 12,788 tests plus 80 site tests; separate API checks and clean regeneration pass.
The linked spec preserves the original September evidence and records the October receipts.
The final PR #4 head must pass its hosted checks before the authorized merge. Publication remains
separate: this adds a direct portfolio analysis API, not an economic-ledger change or release.
The consumer owns acquisition, report/mapping selection, evidence pins and its separately versioned
offline Node handoff. Do not restart DH1–DH7.

**Post-0.1.0 amendment (2026-10-01): selective Greeks and exposure — merged in PR #3.** Follow
[`selective-greeks-and-exposure.md`](./specs/selective-greeks-and-exposure.md): one Black–Scholes
evaluation kernel that computes only requested outputs, named single-Greek methods,
`blackScholes.evaluate`, the `blackScholesEvaluateMany`/`Into` batch family, selective
`exposure(...)` with nine named exposure shortcuts, GEX/DEX selection for `exposureFromGreeks`, and
the per-call expiry-formatter fix (InsiderFinance/totalfinance#1). 0.1.0 is published: statements
elsewhere that there are no released consumers no longer apply, and existing supported calls are
preserved. Main now includes the 0.1.1 release metadata at `b1edf16`; this holdings integration
preserves it without bumping or publishing another version. MCP expansion and deployment remain
separate work.

**Post-0.1.2 amendment (2026-10-06): the New York market day per clock hour.**
`usEquityMarketDayIndex` remembers the New York date per UTC hour (read exactly on an hour's first
visit, confirmed at both ends of the hour on its second) instead of reading `Intl` on every call, so
`flow()`'s per-print 0DTE flag no longer dominates flow analysis. Results and errors are unchanged;
an hour with a mid-hour New York midnight (pre-1883 local mean time) is answered exactly. The
`workflows` bundle budget moves 502.5 → 502.75 KB from a measurement (+196 B). No public API change;
a patch changeset; no version bump or publish here.

Review clarification: read counts are per resident entry, not lifetime guarantees for a UTC hour.
Cacheable hours use 1/2/0 reads on their first/second/later visits; uncacheable hours use 1/3/1.
One-off calls preserve the Intl-read count, not an identical wall-clock cost. Each module instance
has its own bounded cache, and eviction restarts confirmation. Dedicated read-count tests cover
the uncacheable path and eviction between the first and second visits. The original review was
static; integration with the merged verification improvements subsequently passed all 67 focused
time, 0DTE-flow and canonical-serialization tests on Node 22.23.2. Final-head hosted checks remain
the landing gate.

### Preview launch queue (2026-09-07)

**Current work (2026-09-22): prepare the scoped, single-package 0.1.0 release.**
Follow [the publication contract](./specs/scoped-single-package-release.md) before the release
rehearsal. Publish one self-contained library, `@insiderfinance/totalfinance`, plus optional
`@insiderfinance/totalfinance-mcp`; the 25 source workspaces remain private. This supersedes older
multi-package/unscoped-install/preview-version instructions, not financial API contracts or
hosted/organization/website approval gates. Granular imports and tree-shaking remain required.
Preparation may set 0.1.0 metadata; npm publication and website deployment are NOT authorized.
After its verified closeout, follow the [release runbook](./runbooks/release.md), then the separately
approved site deployment. Future WASM stays out of the first release and must preserve ordinary
function calls after explicit one-time activation.

**Previous handoff (2026-09-21): bounded tree-shaking hardening COMPLETE (local) @ `d95634c`.**
The [installed-consumer bundle guarantees](./specs/tree-shaking-and-consumer-budgets.md) close TS1–TS5:
reviewed wrapper/code-registry reductions, self-contained metadata for all 335 indicator names,
installed esbuild/Rollup size/validation gates, and truthful import guidance. Public APIs are unchanged.
Full Node 22 CI and independent Node 24 coverage each pass **559 files / 12,360 library tests**;
the site passes 79 tests, all 25 API reports match, and fresh-checkout regeneration is byte-stable.
**Next: remaining organization and website acceptance in steps 2–3, then the exact versioned
release rehearsal in step 4.** No core implementation remains in this repair. Hosted checks,
publication and deployment retain their separate approval gates; local verification is not a push
or publication receipt.

**Previous handoff (2026-09-21): standalone TotalFinance migration COMPLETE (local);
latest hosted checks remain a release gate.** `InsiderFinance/totalfinance:main` is now the library's source of truth,
with all 25 packages, imports, runtime namespaces, transports, documentation and root-layout CI
migrated without old-name aliases. The code revision is `6eeb459064062511a3889562b64333b6b8c07e10`.
The [migration acceptance record](./specs/standalone-totalfinance-migration.md) owns its verification:
full CI passes independently on minimum Node 22.13.0 and Node 24.21.0, each with 12,088 library
tests and 79 site tests. Hosted generation identified only last-digit noise in diagnostic return
previews; the renderer repair preserves library outputs. Tooling revision `caddcde213d6` passes
another complete byte-stable regeneration and the focused minimum-Node/Node-24 regressions; its
hosted rerun is still required before release. Future library changes belong here, not in the
private app's library copy. The permanent checkout is `/Users/agent/code/totalfinance`.
**Next: the remaining organization and website acceptance in steps 2–3, then the exact
versioned release rehearsal in step 4.** Npm publication, release versions, credentials and website
deployment remain separately approved steps.

**Previous handoff (2026-09-21): freeze repairs COMPLETE (local); source-freeze ready.** The
[September 21 checklist](./specs/pre-publish-interface-repairs.md#september-21-freeze-repair-checklist-takes-precedence-over-historical-completion-claims)
closes the composition/persistence findings from `f4b0e4b65`: hedge capacity, complete authorized
plans, combo lifecycle and scaled net limits, single-charge execution costs, and durable single-use
authorization recovery. Final source `af0d7cd2a` passed complete CI on **Node 22.23.2 and 24.21.0**
(each: **551 files / 12,080 library tests, 79 site tests, all 25 API reports**) and byte-stable
regeneration on Node 22. The linked spec records the full acceptance evidence.
Repository selection and extraction are superseded by the current handoff above. The remaining
organization, production-site and exact-release gates are still required; this older freeze record
does not certify hosted CI or authorize version changes, npm publication, or deployment.

**Previous handoff (2026-09-21):** A1 (valuation
instants) LANDED at `be14108d3`; A2–A8 (one Greek unit system, required volatility scale,
leg-volatility premiums and the position's own horizon, agent-boundary assumptions, contract
multipliers that never default, the options grammar corrections) LANDED at `a750f1cd4`; B1–B7 (MCP
tool names and the envelope, bounded metrics and the stock leg, combo orders, one order vocabulary,
one chain row with `chainGreeks` and `usEquityOption`) and C (hygiene: `isTrustworthy`, null-with-
diagnostic Kelly and Sharpe, the message-prefix and code-registry gates, one name per ratio, one
portfolio VaR door) LANDED at `36cbd5352`. The fresh review above supersedes that revision's
completion claim.
[`pre-publish-interface-repairs.md`](./specs/pre-publish-interface-repairs.md) is the contract for
the fresh-eyes review of head `01a352fdd`: silent financial assumptions (date-only valuation
instants, two Greek unit systems under one name, per-bar volatility feeding annualized consumers,
model premiums ignoring leg volatility, agent-boundary defaults, multiplier fallbacks, the batch
pricer's engine default) and wire contracts that freeze at publish (tool names, the MCP envelope,
unbounded metrics, the stock leg, combo orders, the order vocabulary, the chain row). It lands
before step 4 below; every item changes user numbers or a frozen shape.

**Previous handoff (2026-09-09): signed leg constructors COMPLETE (local).**
[`signed-leg-constructors.md`](./specs/signed-leg-constructors.md) records the three instrument-first
constructors with required signed quantity, full caller/docs migration, removal of the six old leg
helpers, and preserved named Position presets. Source revision `d2da915c` passes full CI
(545 files / 11,968 library tests, 79 site tests, coverage floors, typechecks, lint, builds and all
25 API reports) and clean byte-stable regeneration. This bounded pre-release simplification does
not reopen completed core phases or certify hosted checks. **Next: step 2's organization/hosted-CI
prerequisites and step 3's remaining domain/browser/hosting acceptance below.**

This is the current execution order, not a new core feature phase. Detailed search acceptance lives
in the [site contract's launch-search amendment](./specs/mcp-and-public-docs-experience.md#launch-search-amendment-2026-09-07).
Historical closeout counts above do not certify later source changes.

**Earlier integration evidence: search repair and #336 integration are locally complete.** Merge commit
`fc46353b` passes full CI (544 files / 11,897 library tests, 63 site tests, all coverage floors,
typechecks, lint/format, builds and 25 API reports) and clean byte-stable regeneration. Sector search
is verified on the combined index. These are local Node 26.5.0 results, not a hosted matrix or a
publication certificate. The subsequent introductory-example repair in step 3 is now locally
complete; its separate [acceptance record](./specs/mcp-and-public-docs-experience.md#first-call-examples-amendment-2026-09-08)
covers 24 installed-artifact copies, 79 site tests and the updated public return-shape guidance.
Next: step 2's organization/hosted-CI prerequisites and the remaining domain/browser/hosting
acceptance in step 3. This documentation repair does not reopen core implementation.

1. **Search quality — COMPLETE (local).** Normalize human phrases and API identifiers;
   rank exact names first and useful matching functions/tasks before incidental types; retain all
   import paths and explicit type discovery. Share an in-flight index load, retry failures safely,
   and prevent stale responses. Lock both ranking and loading into CI regression tests.
2. **Release prerequisites — integration COMPLETE; organization gates OPEN.**
   [PR #336](https://github.com/InsiderFinance/insiderfinance-app/pull/336) is integrated into #303
   and locally verified, including sector-performance search. The public source home is now
   `InsiderFinance/totalfinance:main`; standalone Actions jobs actually start. Obtain a passing
   latest supported-Node matrix and release rehearsal before release. Confirm scope/package
   publishing rights, approval-environment reviewers, rollback owner, and website domain/hosting
   destination with the maintainer. No private app source or Git history was imported. These
   organization decisions can run in parallel with website acceptance; they cannot be assumed or
   replaced by local tests.
3. **Production website polish and acceptance — examples COMPLETE (local); deployment acceptance OPEN.**
   Introductory examples now lead with explicit sample inputs, a useful call and its actual output;
   full-playground reproduction and large sample setup are separately expandable. Both copy surfaces
   are installed-artifact tested. This resolves documentation noise without redesigning core outputs
   or replacing `Array.from` with disguised loops. With the domain chosen, implement canonical URLs,
   sitemap, social-sharing metadata, and an explicit staging/development/version-archive indexing
   policy. Verify directory-index routing, real 404s, HTTPS, compression, cache and security headers.
   Complete desktop/mobile/keyboard review of search, navigation, copy actions and every playground;
   check WebMCP in a supported host without treating mocks as real-host evidence. Finish the existing
   app browser and captured-data checks below as well. Provider acquisition/projection, cache
   freshness and rollout remain app-owned; do not silently enable a production engine. The private
   app's installed artifacts, imports and opt-in flags were not renamed by this standalone move;
   migrate and verify those separately when adopting the TotalFinance packages.
   3b. **Pre-publish interface repairs — COMPLETE (local), source-freeze ready.**
   [`pre-publish-interface-repairs.md`](./specs/pre-publish-interface-repairs.md) records the landed interfaces
   (A: assumptions and units at `be14108d3` and `a750f1cd4`; B: wire contracts and C: hygiene at
   `36cbd5352`) and the September 21 composition/persistence closeout at `af0d7cd2a`. Both supported
   Node full gates and clean-tree regeneration pass; no implementation item remains in this repair.
   After step 4, contract changes require the published compatibility/versioning policy.
   3c. **Tree-shaking and installed-consumer budgets — COMPLETE (local) @ `d95634c`.**
   [`tree-shaking-and-consumer-budgets.md`](./specs/tree-shaking-and-consumer-budgets.md) records
   TS1–TS5 acceptance: public API preservation, registry-independent indicator validation,
   esbuild/Rollup installed-consumer gates, import guidance, full CI, independent coverage repeat,
   API checks and clean-checkout byte-stable regeneration. No implementation item remains here.
4. **Freeze and rehearse the exact release revision.** After the preceding source changes, review
   the fixed-group version bump to `0.1.0-preview.0`, regenerate evidence, run the full gates and
   release rehearsal on the committed release tree, and retain the artifact hashes. Use the
   [Stage 5A contract](./specs/preview-integration-and-shipping.md) and
   [release runbook](./runbooks/release.md); historical `0.0.1` manifests are not approval evidence.
5. **Publish the preview after approval, then verify the registry.** Publish only the approved
   tarballs for all twenty-five packages under `preview`, with provenance. Install from the public
   registry in a clean consumer and retain the successful smoke receipt, including site-example
   verification. A partial publish follows the rollback runbook, not a blind retry.
6. **Deploy matching documentation, then announce.** Import the actual registry receipt, build/test
   release-matched pages, retain the immutable version archive and deploy only `site/dist/` after
   separate approval. Smoke the real public domain (including search and versioned pages). Announce
   only after both registry smoke and website checks pass. Stage 5B is a later, separate stable
   cutover; do not label this preview 1.0 or `latest`.

WASM, new data adapters, additional features and hosted/live trading do not postpone this bounded
preview queue. Search implementation is not permission to publish, deploy, merge or switch engines.

No new core feature phase is being opened. The historical freeze-repair checklist is locally complete;
the new bounded bundle hardening must pass its own gates before release integration and acceptance.

For PR #336 specifically, use the
[`sector-performance readiness checklist`](./reviews/sector-performance-readiness.md): it owns
the simple/audited SDK distinction, final gates and app-owned follow-up. No production data endpoint
is implemented by that PR.

**Previous handoff: app dogfooding implementation is complete and locally green; browser/data review and shipping gates remain.**
On 2026-09-07 the maintainer requested comparison against current develop's OPC, GEX/DEX and
volatility/skew, plus the separate net-drift PR. The
[`app dogfooding comparison`](./reviews/app-dogfooding-comparison.md) records the numerical evidence,
reproduced app/library defects, convention differences and proposed ordered implementation checklist.
The user approved its repairs and all subsequent migrations. The
[`implementation tracker`](./reviews/app-dogfooding-implementation.md) owns completion evidence,
rollout switches and the remaining acceptance gates for OPC, GEX/DEX, observed skew and PR #286's
premium-drift workflow. The settled-state repeat passes 11,262 library tests, 38 site tests, 2,127
app tests, typechecks, packed-consumer checks and all-opt-in app compilation. Legacy calculations
remain the default; preview modes do not authorize a
production switch or publication. Do not treat the original comparison's historical findings as
current implementation status. Real browser/keyboard/mobile review remains required: the local
browser permission prompt was declined, so visual and supported-host WebMCP checks are not claimed.
Use [`site/README.md`](../site/README.md) to preview/build and the
[`release runbook`](./runbooks/release.md) to import an actual registry-smoke receipt, preserve version
archives, and deploy after approval. Local tarball examples are green; actual public npm verification
and real external-model evaluations are not replaced by local tests.

After the additional changes and browser review, rerun the exact-revision shipping gates and release
rehearsal. The historical `0.0.1` rehearsal does not certify the integrated MCP/site revision; see the
latest amendment in [`preview-integration-and-shipping.md`](./specs/preview-integration-and-shipping.md).

**Stage 5A publication and Stage 5B stable cutover remain maintainer-held.** Their
release decisions and shipping gates still apply; the completed Phase 3B/Stage 4/7B slices and
review repairs must not be restarted. No commit or push is authorized by this handoff.

## How the documents fit together

| Document                                                                                                       | Authority                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`library-alignment-spec.md`](./library-alignment-spec.md)                                                     | Permanent public-API laws, completed Phase 3A evidence, and the release-blocking Phase 3B surface closeout.                                                                                                                                              |
| [`specs/wave6-quant-moats.md`](./specs/wave6-quant-moats.md)                                                   | The completed finite feature batch and its corrected APIs, mathematics, and per-item verification.                                                                                                                                                       |
| [`specs/phase-3b-public-naming-normalization.md`](./specs/phase-3b-public-naming-normalization.md)             | Whole-repository public naming policy, settled replacements, package/MCP decisions, migration slices, and executable closeout gates.                                                                                                                     |
| [`specs/phase-3b-runtime-semantic-closeout.md`](./specs/phase-3b-runtime-semantic-closeout.md)                 | Ordered Phase 3B implementation, generated artifacts, commit slices, and executable exit evidence.                                                                                                                                                       |
| [`specs/phase-3b-decision-ledger.md`](./specs/phase-3b-decision-ledger.md)                                     | Settled helper-result, positional-pair, runtime, field-semantic, and execution-policy answers for Phase 3B.                                                                                                                                              |
| [`specs/finance-portfolio-backtesting-completeness.md`](./specs/finance-portfolio-backtesting-completeness.md) | Accepted specification and per-slice execution tracker for core finance, valuation, research, performance, foreign-exchange, commodities, durable portfolio, and portfolio-scale simulation. Backtesting is one workstream, not the document's umbrella. |
| [`specs/shared-scenario-runner.md`](./specs/shared-scenario-runner.md)                                         | Completed Stage 4.4b shared cross-domain scenario-runner contract and exact-commit evidence record.                                                                                                                                                      |
| [`platform-completeness-roadmap.md`](./platform-completeness-roadmap.md)                                       | The long-lived layer model and the compute-platform programs: artifacts, market state, extension contracts, durable books, scenarios, and workflows.                                                                                                     |
| [`agent-native-portfolio-and-trading-platform.md`](./agent-native-portfolio-and-trading-platform.md)           | Focused direction for durable portfolio state, the pre-preview local operation/CLI/OpenAPI/MCP slice, later agent simulation/evaluation, safe trade proposals, and execution edges.                                                                      |
| [`roadmap.md`](./roadmap.md)                                                                                   | Broad inventory of shipped and possible quant features; it does not choose the next task.                                                                                                                                                                |
| [`mcp-acceleration-data-growth-strategy.md`](./mcp-acceleration-data-growth-strategy.md)                       | Split execution strategy: exemplary local MCP before preview; data, first-party growth, handles/Apps, hosted MCP, workers, WASM, and wider interop later.                                                                                                |
| Per-feature files under [`specs/`](./specs/)                                                                   | Detailed behavior for one implemented or proposed feature. They do not override this sequence or the alignment laws.                                                                                                                                     |
| [`specs/mcp-and-public-docs-experience.md`](./specs/mcp-and-public-docs-experience.md)                         | Authorized pre-publication MCP/discovery/jobs and complete public developer-site implementation, including installed-example evidence and the agent-evaluation corpus. Public release/deployment remains separately approved.                            |

The historical lovability and developer-experience reviews, and the
[2026-08-01 full implementation review](./library-implementation-review.md), remain evidence, not
active trackers.

## Latest-review findings and their owners

These are incorporated into the controlling stages below; they are not an additional queue.

| Finding                                                                                                                                                                                                                                                                                                                                                            | Required correction                                                                                                                                                                                                   | Owner             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| The complete public graph still uses ambiguous or opaque shorthand across package identities, SDK fields, declarations, artifacts, stable codes, and MCP—not only inside options.                                                                                                                                                                                  | Execute Phase 3B.N first: normalize names semantically, preserve only allowlisted canonical terms, and install a permanent declaration-backed naming ratchet before runtime contracts freeze.                         | Phase 3B.N — DONE |
| Public `blackScholesPrice`/`black76Price` object kernels can ignore an unknown key and return `NaN` for a missing required field at JavaScript runtime.                                                                                                                                                                                                            | Execute the dedicated, identity-deduplicated Phase 3B spec: generate field/runtime ownership, fix the shared boundary, then migrate in independently green package slices—not 3,313 handwritten path fixes.           | Phase 3B          |
| The result-grammar and high-level positional-pair reports contained unresolved decisions.                                                                                                                                                                                                                                                                          | Implement the settled 27-operation helper ledger and ratify the settled 30-operation positional ledger against regenerated identities.                                                                                | Phase 3B          |
| The original CTD proposal conflated a switching grid with delivery-option valuation and could accept a pairwise root that was not on the global frontier.                                                                                                                                                                                                          | The ceteris-paribus globally verified frontier and delivery-date DV01 shipped in `f555b11f`.                                                                                                                          | Closed            |
| The original optimizer proposal treated margin like maximum loss and fed dollar P&L to Kelly; the package direction was also stated backward.                                                                                                                                                                                                                      | Graph decoupling, capital normalization, finite Kelly, and admissibility shipped in `b2888eb4` through `9356745f`.                                                                                                    | Closed            |
| The cube proposal used point density as probability, collapsed the vol dimension, described grid columns like paths, and defaulted drift inconsistently.                                                                                                                                                                                                           | Probability mass, vol/day expectations, conditional break-even, and measure/drift parity shipped in `67034ce1`.                                                                                                       | Closed            |
| Representative-only TA metadata and chart-shaped output types would leave much of the 335-indicator registry ambiguous.                                                                                                                                                                                                                                            | Fuzzy discovery and exhaustive recursive output metadata shipped in `3c3a1d8f` and `8e59ca96`.                                                                                                                        | Closed            |
| The 2026-08-01 implementation review confirmed silent-wrong-number defects that pass every current gate: dealer-convention call walls take a signed max, lattice risk-neutral probabilities are unbounded, seven crypto facades skip the finite postcondition, near-singular covariance passes optimizers unwarned, and strategy builder slot order is unenforced. | Burn down the confirmed-defect list in [`library-implementation-review.md`](./library-implementation-review.md) §3; per the global stop conditions, none may survive the Phase 3B gate.                               | Phase 3B          |
| The 3B.N bulk renames minted spelled-out names that are false: a public `MonteCarloGinleyStream` (McGinley), "MonteCarloNeil–Frey" citations (McNeil), resample interval locals named `impliedVolatility`, and golden-vector generators writing to the retired package path.                                                                                       | Mechanical sweep for the rename-artifact classes with fixes at the source; add the review's affected files to the sweep fixture.                                                                                      | Phase 3B          |
| Defects cluster on public artifact methods (`atSpot`, `scenarioMap`, `levels`, surface lookups) that sit outside the facade wrapper's first-touch guards, Law-12 key checks, and Law-7 finite walk.                                                                                                                                                                | Route rich-class methods through the shared guard/postcondition machinery and add a conformance sweep so method boundaries obey C20 like every other contract.                                                        | Phase 3B          |
| The root README described Phase 3B.N as current and its spellings as non-final after N9 closed; the PR description still names retired package identities and stale counts; install/MCP quickstarts reference unpublished packages.                                                                                                                                | README corrected alongside this row (status paragraph + unpublished-package note); refresh outward PR/launch descriptions from generated counts in Phase 4.                                                           | Phase 4           |
| A blank-sheet finance inventory found category-level gaps hidden by the depth of the existing options/risk surface: no general time-value-of-money layer, DCF/fundamentals, general screening/style factors/event studies, cash-flow-aware returns, coherent FX/commodity front doors, implemented durable portfolio, or portfolio-scale ledger-backed backtest.   | Execute FC0–FC9 in the accepted [`core capability completion spec and tracker`](./specs/finance-portfolio-backtesting-completeness.md). These are pure core capabilities, not data-layer or documentation follow-ups. | Stage 4           |

## Execution sequence

### 0. Phase 3A argument safety — complete

Phase 3A is not outstanding implementation work. It closed against 3,310 public callables; the
regenerated post-Wave-6 manifest now governs 3,313. Financially confusable coordinates use named
requests, retained positional protocols are limited to structurally unmistakable roles, and
signature drift fails CI.

Do not reopen object-versus-positional design without a reproduced counterexample. Phase 3B.N now
corrects the names on those settled shapes; the following Phase 3B work concerns runtime object
boundaries, field semantics, and result contracts—not another argument-style migration.

### 1. Wave 6 quant moats — complete

Every checkbox in the [`Wave 6 spec`](./specs/wave6-quant-moats.md) is closed. The batch shipped the
CTD frontier, optimizer capital/Kelly work, probability-aware what-if cube, and exhaustive TA
discovery/output metadata in independently green commits through `8e59ca96`.

The defined-risk scanner's explicit opt-in expansion for naked/ratio structures is a separately
governed pre-core-freeze feature recorded in the Phase 3B decision ledger. It does not reopen Wave 6
or block Phase 3B.

### 2. Phase 3B.N public naming normalization — COMPLETE (N0–N9, re-closed after RV7)

Execute the
[`whole-repository naming specification`](./specs/phase-3b-public-naming-normalization.md) before
generating the runtime/semantic baseline. It covers all package/import identities, exports,
declaration labels, recursive fields, schemas, stable codes, serialized artifacts, MCP, generated
outputs, and packed consumers.

The phase:

1. installs a declaration-backed public naming inventory and scope-aware allowlist;
2. replaces ambiguous or opaque public shorthand with semantic names and explicit units;
3. renames the volatility and technical-analysis package/domain identities;
4. makes Black-Scholes the discoverable flagship and raw model vocabulary;
5. preserves canonical terms and private formula notation where brevity improves recognition;
6. burns every unresolved naming identity to zero without pre-1.0 compatibility aliases; and
7. executes the spec's `3B.N8-DOCS` task: future designs use final vocabulary now, runnable guidance
   migrates with its executable contract, generators change before outputs, and historical evidence
   remains explicitly historical.

This phase is complete only when SDK, raw, batch, artifact, schema, MCP, docs, and stable wire
contracts use one canonical vocabulary and naming drift fails CI.

**Done — reopened by RV7 and re-closed, and this zero is not the previous zero.** The gate that
first reported an empty queue was measuring "no token the denylist recognized", which is not the same
claim as "reviewed": a digit ended scrutiny (`vol1`, `iv10Put`, `rangeAvg5` — `avg` had been
denylisted since N0 and still passed), an embedded single letter was never checked, and short
truncations (`lo`, `hi`, `mult`, `bb`, `kc`, `rr`, `bf`) were never on the list. Corrected, the queue
was 199. Four batches burned it to 0: the volatility bracket and two-asset spread; the skew desk
vocabulary and candle bodies; the Bollinger/Keltner/multiplier families; and 66 individually-reasoned
NAME entries for published notation (VaR/CVaR, R², p-value, stochastic %K/%D, Ichimoku Senkou spans,
Bollinger %B, greeks partials, Gatheral's `g`, SSVI's `w`, G2++, z-score/Z-spread, k-fold) — names,
never tokens, since one `r` or `k` token entry would exempt every compound containing that letter.

45,747 public naming identities are walked and 0 are unresolved; 41,406 are `explicit`,
4,179 allowlisted canonical terms each carry a written rationale — a gate fails if any is
blank — 159 are scoped notation and 3 are opaque payload interiors. All 115 retired forms have
executable removal evidence (`tools/naming-removals.test.ts`),
behind a gate that fails if a fixture is recorded without an assertion. Eight tests hold the surface;
see “Closeout state (3B.N9)” in the naming spec for the full table, the gate inventory, and — more
useful than either — the list of defects that passed every one of those gates and had to be caught by
reading. The N8 addition worth carrying forward is `tools/spec-mapping-conformance.test.ts`: it reads
the spec’s own mapping rows and fails when a stated target never landed, which is how a written
decision stops being advisory.

### 3. Phase 3B runtime and semantic surface closeout — COMPLETE 2026-08-19 (`af99ee107`)

**Phase 3B is complete.** Every subphase (3B.0–3B.6) closed at green commits: enforcement at
defective ZERO of 5,047 measured candidates, both decision ledgers implemented in full (H 27/27,
P 34 retained / 0 migrated), the packed misuse matrix with the one-round-trip law, and the nine
3B.6 exit conditions each carrying gate-bound evidence — final counts published in the
[alignment closeout](./library-alignment-spec.md). **Stage 4's FC0–FC9 and platform gates have
landed, and the September review repairs are locally verified complete.** The core capability
tracker records the completed slices and maintainer-held release gates; it does not reopen Stage 4
or authorize publication. The historical section below records what Phase 3B required.

#### (historical) Phase 3B runtime and semantic surface closeout — after Phase 3B.N, release-blocking

Execute the dedicated
[`Phase 3B implementation spec`](./specs/phase-3b-runtime-semantic-closeout.md) under the permanent
laws and concise ledger in the
[`library alignment spec`](./library-alignment-spec.md#phase-3b-runtime-semantic-closeout), using the
settled answers in the
[`Phase 3B decision ledger`](./specs/phase-3b-decision-ledger.md). It is a hardening phase, not an
API-philosophy or naming rewrite:

Finishing **3B.0 does not finish Phase 3B or activate Stage 4**. It closes the measurement baseline.
Stage 4 remains blocked until 3B.1–3B.6 and the complete Phase 3B exit gate close at one green commit.
The subphase sequence is:

1. **3B.0 — measure (CLOSED 2026-08-14, RV31):** generate and ratchet the public runtime/field contract inventory—names,
   meanings, types, units, defaults, requiredness, nullability, result behavior, errors, and validator
   ownership;
2. **3B.1 — install enforcement (NEXT):** validate required fields, primitive types, and unknown keys at
   every public object boundary,
   including expert kernels and `core`/`math` object/options/configuration contracts, while retaining
   conventional positional scalar mathematical contracts, private unchecked inner loops, and batch
   throughput—no package or manifest tier receives a blanket exemption;
3. **3B.2 — migrate the surface:** close runtime and field contracts package by package in dependency
   order, with generated artifacts and affected packed-package proof in every slice;
4. **3B.3–3B.4 — finish result and call contracts:** implement H01–H27, remove every resolved
   `HELPER_QUANT_ANSWER_BACKLOG` entry, and bind/prove P01–P30 without object-wrapping retained natural
   calls;
5. **3B.5 — prove real consumers:** run a real clean pack/install smoke with every package/contract
   slice, then the cumulative cold packed-tarball TypeScript and JavaScript matrix, including common
   misspellings and malformed runtime objects; and
6. **3B.6 — close and ratchet:** remove stale tracker notes, drive every unresolved population to its
   declared exit state, run the full evidence suite, and make every completion claim mechanically
   truthful.

Phase 3B is complete only when malformed public objects cannot silently produce `NaN` or a plausible
wrong answer, no user-visible result decision remains labeled pending, and the semantic contract
ratchets are active for all future APIs. The 3,313 callable paths are coverage input, not 3,313
handwritten migrations: the implementation spec deduplicates path, implementation, contract, and
validator identities.

### 4. Core capability completion and platform spine — after Phase 3B

Implement the accepted
[`core capability completion spec and execution tracker`](./specs/finance-portfolio-backtesting-completeness.md)
and the compute-only portions of the
[`platform-completeness roadmap`](./platform-completeness-roadmap.md) in the dependency order below.
This stage fills the missing foundational finance categories first, then builds the tight
abstractions for books, scenarios, market state, reproducible analysis, and portfolio-scale
simulation over them.

#### Stage 4 activation protocol

Phase 3B, FC0–FC6, platform Gates 4.1–4.3, FC7 / Stage 4.4a, and the shared scenario runner / Stage
4.4b are complete. FC7 closed at `a6f9842b`; Stage 4.4b closed at `3095cf91` after its full package,
packed-consumer, generated-evidence, and 9,749-test repository gate passed. Stage 4.5 calibration
and research artifacts closed at `795dd999f` (2026-09-03) after its six slices landed in order from the
accepted contract and the full repository gate, `api:check`, and the packed consumers passed.
Preview P1 closed at `db2df2451` and Stage 7A at `c7bdb260d` (2026-09-03). Stages 4.6, 4.7,
7B.1, and 7B.2 have also landed; their exact evidence is in the core capability tracker.
**The September review repairs above are locally verified complete.** Stage 5A publication remains a
maintainer decision; no already-completed implementation stage should be restarted from this paragraph.
Each reviewed slice closes with code, tests, generated artifacts, and executable evidence before the
tracker activates the next globally ordered dependency-ready row.

This is how the roadmap enters the library: compute semantics land in exported domain packages, never
inside a transport. After Stage 4.5 freezes the shared artifact/research contracts, a narrow preview
lane deliberately pulls forward options-marking truthfulness, protocol-neutral read-only operations,
the local CLI/OpenAPI/MCP adapters, and preview shipping. Those adapters expose the then-current
surface and are extended as Stage 4.6 lands; they may not become a hidden implementation home or
claim the final FC9 freeze early. The Stage 4 tracker owns compute progress; this file owns the global
queue and both release cutovers.

#### 4.0 Complete the missing finance and research foundation

- execute FC0 first: install the settled package graph, shared financial contracts, architecture
  tests, manifest ownership, and evidence plans;
- execute FC1 and FC2: time-value-of-money, cash-flow solvers, loans/capital budgeting, typed
  statements and ratios, cost of capital, DCF, reverse DCF, sensitivities, and comparables;
- execute FC3: declarative screening/ranking, economic style factors, and point-in-time event studies;
- execute FC4: TWR, MWR, Modified Dietz, flow-aware timelines, and reconciled contribution;
- execute FC5 and FC6: coherent foreign-exchange and commodity carry/term-structure front doors; and
- keep every raw/direct calculation independently public and put every new identity under the Phase
  3B naming, runtime, field, result, manifest, finite-success, and packed-consumer ratchets in its
  first commit.

The detailed API names, semantics, acceptance laws, package ownership, and commit slices are fixed by
FC0–FC6. This is implementation work, not another design phase.

#### 4.1 Finish platform Gate A

- ratify the permanent layer and dependency laws;
- add the direct vanilla-intrinsic primitive;
- add an architectural dependency test that prevents upward or cyclic package edges; and
- keep raw functions, facades, compositions, and workflows independently usable.

#### 4.2 Build the shared artifact spine

- immutable, versioned market snapshots with explicit conventions and provenance;
- versioned analysis artifacts and large-table references;
- serializable scenario sets, hashes, replay, and migration policy; and
- JSON-safe representations first, with Arrow mappings added when a measured consumer needs them.

#### 4.3 Add narrow structural extension contracts

- small `Pricer`/requirements protocols and conformance kits;
- no universal instrument superclass or stringly typed mega-dispatch;
- explicit engine choice and inspectable automatic selection; and
- adapters around existing public functions rather than a second pricing implementation.

#### 4.4 Complete durable books and shared scenarios

- **Stage 4.4a / FC7 is `COMPLETE @ a6f9842b` (reviewed 2026-08-29).** It executed the
  [`core capability completion spec and tracker`](./specs/finance-portfolio-backtesting-completeness.md)
  and the ledger, economic-event, P&L-reconciliation, replay, and package-boundary decisions in
  [`agent-native-portfolio-and-trading-platform.md`](./agent-native-portfolio-and-trading-platform.md)
  as the accepted durable-portfolio contract. Its immutable ledger, identity, events, transactions,
  lots, settled/unsettled cash, financing, income, lifecycle, grouping, multi-currency valuation,
  policy, reconciliation, serialization, migration, replay, and flow-aware performance laws are
  closed; its transport, authorization, agent evaluation, and broker stages remain later edge work.
- **Stage 4.4b is `COMPLETE @ 3095cf91` (verified 2026-09-01).** The
  [`shared-scenario-runner contract`](./specs/shared-scenario-runner.md) closed with the independent
  `@totalfinance/scenarios` package, cross-domain full/Taylor valuation, exact aggregation/replay,
  first-party spot/options/bond adapters, bounded extension callbacks, and all package/runtime/
  generated-evidence gates green.
- Preserve `analyzeBook(...)`, `stressTest(...)`, `taylorPnl(...)`, every direct pricer, and every
  raw calculation as independent small calls. The runner is additive, never a mandatory framework.

#### 4.5 Complete calibration and research artifacts

- **`COMPLETE @ 795dd999f` (2026-09-03).** The decision-complete
  [`docs/specs/calibration-research-artifacts.md`](./specs/calibration-research-artifacts.md) was
  authored, adversarially reviewed, revised, and accepted before any code. It settles package and
  import placement (subpath-only `./artifacts` adapters, core structural contracts), the
  fitted-model/calibration artifact grammar and sixteen families, FC3 research-run inputs and
  comparisons, Gate B save/restore/migration/replay at two levels, provenance and diagnostics
  preservation, bounded-work policy, direct-function parity, six ordered implementation slices,
  and exact exit evidence. All six slices landed (core contracts `d99391536`, warm starts and
  mappers `13b31f096`, `@totalfinance/volatility/artifacts` `1029515ff`,
  `@totalfinance/fixed-income/artifacts` `a655d0c01`, `@totalfinance/research/artifacts` `cebe2c046`,
  packed consumers / README snippets / cast-free read doors `795dd999f`); the completion record and
  the ticked exit gate live in the contract. Stage 4.6 stays behind the preview lane.
- make fitted models serializable, comparable, replayable, and diagnostics-preserving;
- add reproducible research-run artifacts and comparisons over FC3 screening, factors, event studies,
  and the existing statistical-hygiene functions; and
- keep every direct calibration, backtest, performance, and risk function independently callable.

#### Preview lane — local repairs complete; publication maintainer-held

The first public release is an explicitly pre-1.0 preview, not the stable-core declaration. Its
three original gates are recorded below. P1 and Stage 7A landed; Stage 5A slices 1–3 landed, while
publication remains held. Stages 4.6/4.7 subsequently landed ahead of publication; the September
repairs are locally verified complete. Release work still requires the maintainer's authorization
and the separate shipping gates.

1. **Preview P1 — options marking truthfulness (`COMPLETE @ db2df2451`, 2026-09-03).** Amended and implemented the
   [`options-backtest contract`](./specs/options-backtest.md) so current-contract implied volatility,
   missing/stale mark policy, assumptions, provenance, and direct-pricer parity are truthful. The
   function remains `optionsBacktest`; no versioned API fork or compatibility alias is created.
2. **Stage 7A — local operations and transports (`COMPLETE @ c7bdb260d` — contract [`local-operations-and-transports.md`](./specs/local-operations-and-transports.md) accepted 2026-09-03; all seven slices landed 2026-09-03: `@totalfinance/workflows` (the registry, the runtime, the twenty-four operations re-homed, ten journey operations, handles / stores / the worker-terminated job runner under `./local`), the `totalfinance` binary, `@totalfinance/http` with its generated OpenAPI document, the MCP preview gate, and transport parity proven across SDK / registry / CLI / HTTP / MCP plus the packed consumers; historical next row = Stage 5A).** Originally executed AT2 and the local/read-only part of AT3
   from the agent-platform spec, plus the local-MCP preview gate: one protocol-neutral operation
   registry, machine-first CLI, generated OpenAPI/local HTTP, and protocol-correct local MCP over the
   same public schemas and results. No provider, remote tenancy, portfolio mutation, proposal/order,
   or broker capability enters this slice.
3. **Stage 5A — preview integration and shipping (`MAINTAINER-HELD; LOCAL REPAIRS COMPLETE` — contract [`preview-integration-and-shipping.md`](./specs/preview-integration-and-shipping.md) accepted 2026-09-03; slices 1–3 landed @ 80650531d — every package to the metadata table, `STABILITY.md` shipped in all twenty-five, changesets in `preview` pre-mode, the preview-surface audit in CI, the community and security files, the rollback and release runbooks, `release:dry-run` hash manifest, the approval-gated `totalfinance-release.yml`, the registry smoke rehearsed against a local registry in CI; slice 4 (the publish) BLOCKED on the maintainer's Decision 8 — the public repository, npm scope rights, the `npm-publish` environment; Stage 7A closed @ c7bdb260d).** After maintainer authorization, run the relevant FC9 discovery, cold-user,
   semantic-parity, generated-evidence, and packed-consumer checks over the preview surface; finish
   public metadata/docs/CI/source maps/security/release automation; publish an explicitly pre-1.0
   fixed package group; and smoke the actual registry artifacts with rollback ownership in place.

Historically, P1 and Stage 7A could proceed in parallel after Stage 4.5; `optionsBacktest` entered
the operation registry only after P1. Both are complete, and Stage 4.6 added its flagship operations'
registry/CLI/OpenAPI/MCP adapters and parity in their own slices. Do not replay this prerequisite
sequence as new work.

The preview cutover does **not** itself certify FC8/FC9 or the stable API. Those stages have separate
historical completion records and the September repairs are locally verified complete. Preview
publication remains explicitly pre-1.0 and requires the maintainer's release decisions.

#### 4.6 Complete portfolio-scale and cross-asset backtesting

**`COMPLETE @ 839a955e7` — contract [`portfolio-scale-backtesting.md`](./specs/portfolio-scale-backtesting.md) accepted 2026-09-03; six slices landed in order (the shared contracts; `crossSectionalBacktest`; the grid, the run artifacts, `cross_sectional_run`; `optionsBacktest` over a position book; `portfolioBacktest` with the eight adapters; `portfolio_run`, the out-of-sample verbs, the property suites, the guide) and the exit gate ticked in the contract, one row held open by the maintainer's standing performance deferral. Begun and completed ahead of the Stage 5A publish by the maintainer's decision (2026-09-03); the publish slice is untouched. Historical next row: Stage 4.7, now also landed; the September review repairs are locally verified complete.**

- execute FC8 only after FC3, FC4, FC7, and the shared artifact/extension contracts are green;
- preserve the shipped `vectorized`, `eventDriven`, and `optionsBacktest` calls;
- add point-in-time cross-sectional/factor simulation, portfolio-grade options backtesting, multiple
  concurrent positions, portfolio cash/margin/risk, and ledger-backed cross-asset lifecycle handling;
- make execution reality explicit through fill, cost, slippage, latency, liquidity, borrow, margin,
  settlement, session, and ambiguity policies; and
- emit the same economic events FC7 reduces so backtest, replay, paper, and later live paths share
  accounting rather than merely similar-looking reports.

#### 4.7 Integrate and freeze the expanded core

**`COMPLETE @ 530eb6de8` — contract [`fc9-integration-and-core-freeze.md`](./specs/fc9-integration-and-core-freeze.md) accepted 2026-09-04; five slices landed in order (the three gates; the two remaining flagship operations; the end-to-end and levels guides with the generated field reference; `pnpm regen:check` and its hosted job; the FC0–FC9 sweep and the core-freeze gate) and the exit gate ticked in the contract. That was the original core-freeze sign-off; the September review repairs are now locally verified complete. Independently, two rows stay open by standing decisions — the performance budget (the maintainer's deferral of acceleration work) and the hosted matrix (GitHub Actions billing has kept every hosted run from starting since 2026-09-03). Next handoff: the Stage 5A publish (maintainer-held) and, behind it, Stage 5B.**

- execute FC9: umbrella/subpath discovery, executable cold-user journeys, workflow readiness,
  generated references, numerical evidence, semantic parity, and packed-consumer proof;
- run the full Phase 3A/3B and platform gates against the expanded surface at one exact commit; and
- close every FC0–FC9 checklist and exit gate before declaring the core frozen.

This is the one true final integration/freeze stage. Stage 5A's preview audit is deliberately rerun
over the expanded Stage 4.6 surface; it is not recorded as an earlier completion of Stage 4.7.

This stage is complete when the compute library has a coherent professional composition layer without
requiring a provider, network, credential, process-wide clock, database, MCP server, or UI.
Every public surface added in this stage must satisfy the Phase 3B runtime and field-level ratchets in
its first commit. Re-run the complete Phase 3B gate against the final platform surface before the
core freeze; do not create a second deferred semantic-audit backlog.

### 5. Phase 4 lovable shipping — preview and stable cutovers

Stage 5A is pulled into the preview lane after Stage 4.5, Preview P1, and Stage 7A. Stage 5B runs after
the Stage 4.7 stable-core freeze. Both cutovers require:

- canonical public repository and package metadata;
- hosted Node 22/24 CI and publish dry-runs;
- contributor-clean bundle-report generation across supported toolchains: retain exact byte budgets
  and structural gates while using either a canonical generation environment or a coarser stable
  displayed measurement so `pnpm artifacts:update` does not oscillate by platform;
- docs site, executable public examples, source-map verification, migration/release guidance;
- CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, governance, and support paths; and
- cold-user adoption tests against packed packages.

**Every-public-publish gate:** neither cutover closes at a successful dry-run. Before publishing:

- every release-blocking gate passes at one exact commit;
- the release version and fixed package group are selected explicitly;
- metadata, hosted CI, public docs/examples, source maps, provenance, dry-run hashes, changesets/
  release notes, and security/community files are complete;
- an authorized maintainer approves the exact artifacts;
- the package group publishes atomically with the matching Git tag and GitHub release;
- clean consumers install and smoke-test the actual public-registry artifacts; and
- rollback/yank ownership and response steps already exist.

The preview additionally requires a visibly pre-1.0 version, an explicit stability/experimental
surface statement, Preview P1, Stage 7A, and the Stage 5A launch-surface audit. The stable release
additionally requires every FC0–FC9/Stage 4.7 gate, complete expanded SDK/CLI/OpenAPI/MCP parity, final
release guidance, and explicit stable-version authorization. A preview registry smoke never
substitutes for the stable artifacts' own post-publish smoke.

Shipping work may reveal defects, but it may not casually redesign the settled core contracts. A
reproduced correctness or misuse-resistance failure returns to the alignment process.

### 6. Data and the first-party growth loop

Implement the provider/data contracts and first-party InsiderFinance path from
[`data-layer.md`](./data-layer.md) and
[`mcp-acceleration-data-growth-strategy.md`](./mcp-acceleration-data-growth-strategy.md): capability
discovery, normalized query results, provenance/quality/freshness, reference adapters, first-party
chains/flow/history, entitlement-aware errors, caching, and dataset handles.

Compute packages remain provider-free. Data enters through explicit edge packages and normalizes into
the already-frozen market/artifact contracts.

### 7. Agent workflows, transports, Apps, remote operation, and live state

Stage 7 is split by dependency rather than postponed as one block. **Stage 7A** is pulled forward
after Stage 4.5 and before preview; **Stage 7B** remains after the stable compute freeze and, where
required, Stage 6 data. The early slice is local, read-only, provider-free, and transport-focused.

The focused requirements and acceptance journeys in
[`agent-native-portfolio-and-trading-platform.md`](./agent-native-portfolio-and-trading-platform.md)
are part of this queue, not an independent someday-roadmap. Its `AT0`–`AT8` labels span several
global stages because agent readiness starts with durable financial truth rather than with a
transport. This crosswalk is controlling:

| Focused slice                                              | Global placement                           | Dependency decision                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `AT0` contract/package ratification                        | Stage 4.0, before 4.4 implementation       | Install the ownership, versioning, and dependency direction settled by FC0 before durable portfolio types freeze.                         |
| `AT1` durable portfolio ledger                             | Stage 4.4                                  | Build the event-derived ledger, replay, and P&L reconciliation as compute-only platform foundations; do not defer them to the agent edge. |
| `AT2` operation registry and read-only workflows           | Stage 7A, before preview                   | Extract the protocol-neutral contract after Stage 4.5; expose only the then-green compute surface and extend it alongside later slices.   |
| `AT3` local artifacts/jobs, CLI, OpenAPI, and MCP adapters | Stage 7A, after `AT2`, before preview      | Reuse Stage 4 artifacts; add local durable jobs and transports without duplicating calculations or schemas.                               |
| `AT4` trading environment and Agent Bench                  | Stage 7B, after Stage 4.6 and `AT1`–`AT3`  | Evaluate agents over the complete deterministic ledger, simulator, operations, and artifacts users receive.                               |
| `AT5` proposal, policy, authorization, and paper execution | Stage 7B, after `AT4`                      | Paper execution and reconciliation close before any live-order edge is considered.                                                        |
| `AT6` connected data and live monitoring                   | Stage 6 foundations, then Stage 7B         | Provider/data contracts land first; monitoring remains a distinct capability from order placement.                                        |
| `AT7` Agent2Agent and hosted operation                     | Stage 7B, after durable jobs and artifacts | Adapt the shared operations; do not create Agent2Agent-only financial semantics.                                                          |
| `AT8` optional live broker adapters                        | Separately authorized after Stage 7B       | Not part of the default library/MCP release and never enabled without the complete venue-specific safety and operational gate.            |

Within Stage 7, preserve that dependency order even when independent adapters can be developed in
parallel:

- extract a protocol-neutral, effect-aware workflow registry before adding transport-specific state
  or write operations;
- preserve the curated local compute tools;
- add local market, book, scenario, result, and job handles before preview; dataset and
  entitlement-bearing handles wait for Stage 6/7B;
- add only the high-value chain, strategy, book, and research workflows;
- add machine-first CLI, generated OpenAPI/local HTTP, and local MCP in Stage 7A; attach MCP Apps to
  shared workflows later rather than creating UI-only duplicate tools; add Agent2Agent only after
  shared artifacts and durable jobs are stable;
- implement the seeded trading-agent environment, Agent Bench, and proposal/preflight/policy/paper
  lifecycle before considering a live broker adapter;
- add auth, tenancy, budgets, jobs, history, and entitlements before remote hosting; and
- add live incremental analytics only with a concrete consumer and record/replay parity.

#### 7B.1 Trading-agent environment and Agent Bench (`AT4`)

**`COMPLETE @ f7677ebcb` — contract [`trading-agent-environment.md`](./specs/trading-agent-environment.md)
accepted 2026-09-05; five slices landed in order (1 @ `83ee0c64d` the stepper seam and the environment core;
2 @ `35dd160e4` limits, the mask, the reward, features; 3 @ `5680655fa` the episode verb, the `environment`
run kind, the twenty-scenario library; 4 @ `2fe238e27` Agent Bench and the guide; 5 @ `f7677ebcb` the
`environment_episode` operation and the closeout); every exit-gate row ticked and the completion record
written.** `AT4` is the first dependency-ready row after the Stage 4.7
freeze that needs no provider, host, broker, or maintainer decision, so it executes while the Stage 5A
publish waits on the maintainer:

- drive `portfolioBacktest`'s own per-instant loop from outside through a stepper seam — one loop,
  two callers, byte-identical results for the existing verb;
- keep the next-observation law (an order decided on observation `k` meets the market at `k + 1`)
  and the no-leak observation contract as executable gates;
- declare the reward as a composition whose components are always returned separately and never
  change the accounting;
- maintain a seeded synthetic episode library with executable expectations, save/replay/compare
  episodes as run artifacts, and publish Agent Bench with operational conformance reported apart
  from strategy quality; and
- expose one declarative operation (`environment_episode`) across the five transports; stateful
  stepping over a transport, paper execution, and any live edge stay in `AT5`–`AT8`.

#### 7B.2 The safe trade lifecycle and paper execution (`AT5`)

**`COMPLETE @ 44cd9d72e` — contract [`trade-lifecycle-and-paper-execution.md`](./specs/trade-lifecycle-and-paper-execution.md)
accepted 2026-09-05; five slices landed (`b25e28573`, `f3ef2b2ce`, `834a11758`, `ac3e00885`, `44cd9d72e`): the artifacts, normalization, the policy, preflight · the grant, the journal, reconciliation · the paper broker over the engines' own fill path and the hazard suite · capabilities, stores, `tradePack`, the transports, parity, the packed consumer · the guide, the example, the agent-native amendment, the closeout.** `AT5` follows 7B.1 directly: it composes the environment's grammar, FC7's
ledger and monitor, and FC8's execution policy into the one lifecycle through which a decision may
become an order — on paper only; live adapters stay `AT8`:

- every stage is an explicit, content-addressed artifact and every write an explicit effect;
- preflight never upgrades missing information into an allow;
- authorization binds an exact plan hash, both snapshot hashes, an expiry, and a bounded key set;
- the paper broker fills through the declared execution policy and reaches the ledger through the
  same normalized fills the engines emit; every hazard the live boundary would face is proven here;
- the runtime gains explicit capabilities, and the trade operations refuse without them.

### 8. Measured acceleration and wider interop

- publish repeatable workload benchmarks first;
- use workers and transferable/Arrow data for large workloads;
- pilot fused scenario-map WASM and retain it only when cold and warm end-to-end results win;
- require scalar/facade/batch/worker/WASM parity; and
- build cross-language clients around stable schemas and artifacts in response to actual demand.

## Global stop conditions

Do not advance to the next row or cutover in the authoritative sequence while the current row has:

- an unchecked status item in its controlling spec;
- a raw crash, silent ignored field, non-finite successful result, or plausible wrong-number path
  introduced or touched by that stage;
- any known pre-existing defect without an explicit owner in the immediately following
  release-blocking gate (the current raw-kernel seed defects are owned by Phase 3B, and no release is
  allowed before that gate closes);
- a Stage 4 FC workstream begun before its declared dependencies or with an unchecked prerequisite
  contract from the core capability completion spec and tracker;
- Stage 4.4 or 4.6 implemented with a private ledger, P&L, event, fill, or accounting engine instead
  of the shared FC7 semantics;
- Preview P1 begun before Stage 4.5 closes, or a preview published before P1, Stage 7A, and Stage 5A
  close with executable evidence;
- `optionsBacktest` presented as production-ready while current market volatility can be silently
  replaced by entry volatility or the marking policy is absent from its result assumptions;
- a Stage 7A adapter that owns finance logic, changes a domain schema, permits writes/orders, depends
  on provider credentials, or lacks SDK/CLI/OpenAPI/MCP parity evidence;
- Stage 5B stable shipping begun while any FC0–FC9 checklist, workstream exit gate, or complete
  Stage 4.7 core-freeze item is unchecked;
- unresolved API-report, manifest, generated-doc, packed-consumer, or full-CI drift;
- a public publish attempted without its preview-or-stable release gate and post-publish registry
  smoke;
- a new package dependency cycle or an abstraction that fails the platform roadmap's five-question
  abstraction test; or
- prose claiming completion that is not backed by executable evidence.

Within a stage, independent tasks may run in parallel only when they do not settle the same public
types, package edges, or semantic vocabulary.

C3 current checkpoint: the required public-door teaching correction and larger-window restoration
regression pass, with192 focused source/fixture/whole-budget cases. Two new installed Rollup cases
still exceed their approved11008B ceiling (13087/13117B); all other new data budget cases pass.
See [the current verification record](./reviews/community-connectors-c3-2026-11-02.md). Work stops
at requeste2fef6ff's explicit cap-failure review point: no further cap increase, shared optimization,
PR push or hosted acceptance. Ordered generation remains incomplete, feature in progress.

## Final-cap review: narrow local teaching boundary

Coordinator request `a7b9b455-1245-85bd-a12e-ed5a2d99f7cb` identified the broad asynchronous
priceBars try/catch as the avoidable Rollup retention cause. Removing only the message rewrite
was insufficient. The independent copied-artifact experiment measured named/root Rollup
10895/10914B with the catch scoped to local argument/control validation, preserving the public
priceBars teaching prefix and zero provider calls on malformed dates. Those experiments are
historical diagnostics, not final generated/artifact acceptance. No further cap increase is
approved or applied. Source now scopes teaching catches to local request/control validation and
the discovered pageSize check; acquisition/provider failures retain their typed safe boundary.
The 40k canonical restoration regression and unchanged individual-page/hard limits remain.
Final focused window/conformance/whole-budget verification passes130 tests; final packed,
generated/public and hosted receipts remain pending at this checkpoint.
