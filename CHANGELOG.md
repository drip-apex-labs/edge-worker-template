# Changelog

Changes to the Apex Edge Worker, newest first, in Keep a Changelog format.

## [1.2.40] - 2026-12-24

### Added
- The Edge Engine can safely reorder verified product cards for an explicit merchandising slate without changing the default Worker route.

## [1.2.39] - 2026-12-22

### Added
- A variation switched off on a running test keeps its share of visitors without serving them: those visitors see the original page and are not counted, and every other variation keeps its visitors.

## [1.2.38] - 2026-12-21

### Fixed
- Edge page requests now respect tracking refusals before assigning visitors, setting identity cookies or sharing tracking data with the origin.

## [1.2.37] - 2026-12-20

### Fixed
- The page script now respects a visitor’s tracking refusal before starting analytics or forwarding a consent grant.

## [1.2.36] - 2026-12-17

### Added
- The optional Guardian mode checks the current configuration before assigning a variation. The status endpoint reports a missing configuration URL when this mode is enabled.

## [1.2.35] - 2026-12-10

### Fixed
- Inline tracking now follows consent refusals reported by the browser SDK and discards buffered events.

## [1.2.33] - 2026-12-04

### Fixed
- Shops using consentmanager.net, JTL-Shop, CookieYes, or Didomi defer experiment delivery to the browser SDK, which reads consent from the configured provider.

## [1.2.32] - 2026-12-03

### Changed
- The shared edge config type allows a host list on proxy event delivery; edge behavior is unchanged.

## [1.2.31] - 2026-12-03

### Changed
- Removed the retired embed beacon from the edge configuration type; edge behavior is otherwise unchanged. (#20230)

## [1.2.30] - 2026-12-02

### Changed
- Edge-proxied stores no longer run edge tests or goal handlers on cart, checkout and payment pages; those pages always come straight from the store.

### Fixed
- Cart, checkout and payment paths (including Shopify Markets locale prefixes such as `/de/cart` and the `/cart/c/` and `/checkouts/cn/` token paths) pass to the origin untouched: no edge rewrite, redirect, goal injection or config read runs there.
- Form POSTs and every cart, checkout or payment request (such as a cart permalink) are no longer aborted at the origin fetch deadline; only other GET and HEAD requests carry it.

## [1.2.29] - 2026-12-02

### Changed
- Re-apply the Worker auth cache and server-side assignment targeting (#21326, #21662) that 1.2.28 backed out; edge behavior matches 1.2.27.

## [1.2.28] - 2026-12-01

### Fixed
- Back out the Coop Worker auth cache (#21662); behavior returns to 1.2.26.

## [1.2.27] - 2026-11-25

### Changed
- Updated the shared assignment evaluator to support explicit server-side targeting context and defer ordered decisions when required claims are missing.

## [1.2.26] - 2026-11-22

### Fixed
- Reverted the consent change of 1.2.25 (#20865): storefront consent tools no longer outrank the stored Apex cookie, because returning visitors got a new visitor id on every page. The 1.2.24 behaviour is back while the change is reworked. (#20886)

## [1.2.24] - 2026-11-18

### Security
- The edge proxy builds upstream URLs from the configured origin only and rejects storefront paths starting with `//` with HTTP 400. (#20119)

### Added
- Config requests send the Edge Worker version so Apex can count which template versions are deployed. (#20119)

## [1.2.23] - 2026-11-12

### Changed
- The canonical URL, page and composed targeting matchers moved into the shared runtime so historical profit planning can reuse them; matching behavior is unchanged. (#11423)

## [1.2.22] - 2026-11-10

### Privacy
- Shops whose data protection storage mode is "memory" get no `drip_uid` and no `drip_xgroups_v1` cookie from the edge: not on proxied pages, redirects, `/assign`, baseline views or after a failed config read. In memory mode the edge makes no assignment and serves the page SDK-only, so the SDK is the page's only visitor identity. Default mode and strict consent are unchanged. (#17058)

## [1.2.21] - 2026-11-07

### Security
- Merchant regex URL rules that could backtrack catastrophically on a visitor's URL (overlapping repeats, chains of separated repeats, alternation chains, lookarounds, unanchored repeat chains) are no longer evaluated at the edge; the Apex SDK decides them in the browser. Simple wildcard rules match without a regex, so many wildcards no longer slow the edge. (#16795)

## [1.2.20] - 2026-11-05

### Security
- HTML mutations are applied at the edge only when they are plain markup (listed tags, quoted attribute values, balanced nesting) whose attributes pass the shared rule; anything else is left to the Apex SDK, which sanitizes it in the browser. Every URL-bearing attribute is checked as a URL. (#16137)

## [1.2.19] - 2026-10-26

### Changed
- Honor feature-flag end dates in cached configurations, including forced assignments and ordered audiences. Deadline metadata stays on every rule and base entry; owner identity remains management-only. (#12062)

## [1.2.18] - 2026-10-25

### Changed
- Update the shared config contract for SDK diagnostic sampling. Experiment assignment and rendering behavior stay unchanged. (#12500)

## [1.2.17] - 2026-10-23

### Changed
- Apply ordered feature-flag audience suppression after exclusions, including holdbacks, and retain rule identity on exposures. (#11960)

## [1.2.16] - 2026-10-21

### Fixed
- The custom code error budget stops a failing custom-code item after the configured number of errors per pageview. (#11386)

## [1.2.15] - 2026-10-21

### Changed
- The shared targeting engine can evaluate new versus returning rules for price and offer tests from the value the Apex SDK reports. The edge worker passes no such value, so its own assignments are unchanged. (#10968)

## [1.2.14] - 2026-10-20

### Fixed
- A customer screenshot preview stays silent after the first navigation: the persisted `drip_qa_screenshot` cookie keeps the forced variation but the injected runtime sends no analytics and no Shopify assignment sync. (#7445)

## [1.2.13] - 2026-10-20

### Changed
- The audience matcher moved into the shared targeting module so the launch check can reuse it; behaviour unchanged. (#11241)

## [1.2.12] - 2026-10-20

### Fixed
- The shared targeting engine also treats stored device attribute rules (`device.type` equals, in, not in) as device rules for price and offer tests. The edge worker passes no device class, so its own assignments are unchanged. (#11241)

## [1.2.11] - 2026-10-19

### Changed
- The shared targeting engine can evaluate device rules for price and offer tests from the device class the Apex SDK reports. The edge worker passes no device class, so its own assignments are unchanged. (#9041)

## [1.2.10] - 2026-10-18

### Changed

- Experiments whose visitors are counted at checkout no longer send a storefront exposure from the edge runtime; assignment, goals and the Shopify assignment sync are unchanged. (#10015)

## [1.2.9] - 2026-10-17

### Added
- A QA force of `EXP:~` holds that experiment at Original: the edge assigns and renders nothing for it, and other experiments are evaluated normally. (#5013)

## [1.2.8] - 2026-10-06

### Changed
- Updated compatibility with forced-preview QA asset diagnostics in storefront configuration. (#8216)

## [1.2.7] - 2026-10-03

### Changed
- Targeting now uses the same shared matcher as the browser SDK. A customer regular expression that fails the shared safety check (nested repeats, quantified backreferences, or two or more unbounded repeats with no literal between them, such as `a+a+`) is no longer run at the edge; that experiment is served by the SDK alone. `url.query` conditions, empty `contains` values and missing countries now match exactly as in the SDK. (#7682)

## [1.2.6] - 2026-09-30

### Changed
- Updated compatibility with the storefront config's on-page surveys block, which the worker passes through unchanged. (#7117)

## [1.2.5] - 2026-09-29

### Fixed
- Count-once goals now count independently for each experiment and can fire again after a results reset, while preserving previously counted goals. (#5635)

## [1.2.4] - 2026-09-26

### Changed
- Combined the delivery-source reporting and API-only flag compatibility updates in one worker version.

## [1.2.3] - 2026-09-26

### Changed
- Updated compatibility with API-only feature flags so they remain separate from storefront experiments. (#6677)

## [1.2.2] - 2026-09-26

### Changed
- Updated compatibility with delivery-source reporting so Apex can identify the code actually delivered to the storefront. (#6712)

## [1.2.1] - 2026-09-23

### Changed
- Updated compatibility with per-shop data layer adoption settings; existing data layers are adopted immediately by default. (#6449)

## [1.2.0] - 2026-09-18

### Added
- Standalone Cloudflare Worker deployment with edge experiment assignment, HTML changes, and Apex SDK delivery.
- Cached configuration, installation diagnostics, and SDK-only fallback when the worker cannot safely run experiments at the edge.

Versions before 1.2.0 are only in the repository history.
