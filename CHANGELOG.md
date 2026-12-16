# Changelog

All notable changes are recorded here. This project follows
[semantic versioning](https://semver.org/): while the major version is `0`, a
minor bump may change behaviour.

## [Unreleased]

### Added

- An Install Pensa button with smartphone browser guidance and a real,
  user-triggered push notification test.

### Fixed

- Accept standard browser push subscriptions and reconcile device registration
  with the current session.

## [0.12.0] — 2026-12-13

### Added

- Installable progressive web app shell with offline application assets and
  push-compatible service worker.
- Account-scoped offline snapshots of your wish list and household-managed
  wish lists, with reconnect refresh and privacy-safe cleanup on sign-out or
  account change.

## [0.11.0] — 2026-11-30

### Added

- Persistent bilingual notification inbox and opt-in browser push for batched
  wishlist additions, occasion digests, reservation progress and participation
  events, with independent per-type/channel preferences, local quiet hours and
  a durable PostgreSQL worker. In-app opt-out hides retained messages and unread
  counts without replaying missed activity. Push signing keys are provisioned
  automatically and persisted in PostgreSQL, with optional environment overrides.

- Participants in the organizer's household can co-manage gift reservations,
  including progress, cancellation, gift details and participation requests,
  without changing recipient privacy or original organizer attribution.

## [0.10.0] — 2026-11-29

### Added

- The dashboard lists everyone in your families once, with direct access to
  their wish lists even when they have no upcoming occasion or wishes.

### Changed

- Household and family management now have separate navigation destinations.

### Fixed

- Household member identities and role badges remain readable when actions wrap
  at constrained card widths.
- Gift participant choices now follow the recipient's families rather than the
  organizer's other families, including when changing an off-list recipient.

## [0.9.1] — 2026-10-31

### Fixed

- Wishlist dragging now uses pointer events instead of native drag-and-drop.
  The row follows
  the cursor and the other wishes make room. Releasing the mouse drops it, and
  *Escape* cancels. Dragging no longer uses the browser's native drag-and-drop,
  which could leave a picked-up row stuck until the page was reloaded.

## [0.9.0] — 2026-10-31

### Added

- Wishlist rows have *move to top* and *move to bottom* buttons next to the
  up/down arrows, on your own list and on household-managed lists.

### Fixed

- Dragging a wish is more reliable: images and links inside a row no longer
  take over the drag, and the dragged row and drop target are highlighted.
- Editing quickly no longer runs into *Too many requests*: the general API
  limit is now 600 requests per minute instead of 300 per 15 minutes.
  Authentication routes keep their strict limit.

## [0.8.1] — 2026-10-31

### Fixed

- Personal and household-managed wishlist reordering now saves the latest order
  after a short pause, instead of reloading the entire application after every
  move. Writes are serialized, failed saves stay visible with an explicit retry,
  and pending changes survive in-app navigation ([#31](https://github.com/aileo/pensa/issues/31)).
- A rate-limited or temporarily unavailable session check now offers recovery
  instead of showing the sign-in form. Only a confirmed expired session is
  treated as signed out.

## [0.8.0] — 2026-10-31

### Added

- Adding a wish that matches one already on the list — same normalized link or
  title — shows both side by side and offers to cancel, view the existing wish
  or add it anyway ([#9](https://github.com/aileo/pensa/issues/9)).
- Search also finds past gifts, under the history's access rule, and opens the
  history on the matching entry ([#13](https://github.com/aileo/pensa/issues/13)).
- A Playwright script generates French and English screenshots for the user
  guides, locally and on CI before the documentation site is built.

## [0.7.0] — 2026-10-31

### Added

- Recipient-filtered gift history across recorded occurrences, with newest-first,
  oldest-first and recipient A-Z sorting, persistent URL selections and clear
  unavailable-recipient, loading, error and empty states ([#14](https://github.com/aileo/pensa/issues/14)).
- Contextual history entries with recipient, organizer, participants, occasions
  and gift dates when available, with normalized, limited public identities.
- Wish search results identify their list owner and clear stale results while
  searching, with explicit loading and error states.
- Off-list gift actions above long wish lists and beside member/occasion
  navigation, with editable recipient and occasion prefills, private defaults,
  and loading/error safeguards when switching recipients ([#8](https://github.com/aileo/pensa/issues/8)).
- Family-admin promotion and demotion controls with account eligibility and
  last-administrator protection.

### Changed

- Phone and tablet layouts use single-column form fields, tighter field/card
  padding and touch-friendly actions. Navigation, wish lists and reservation
  progress adapt to narrow screens; the documentation website has compact
  home/document spacing and a viewport-aware search dialog.
- Completed gift snapshots are deliberately shared with the recipient's current
  family members, excluding the recipient, including formerly private gifts.
  Current household/family membership is checked on each request; active private
  reservation access remains limited to organizers and participants.

### Fixed

- Deleting a reserved wish preserves the commitment as a private off-list
  gift, with its progress and participants intact and open contributions
  disabled. Existing affected commitments are repaired on migration.
- Direct private off-list reservation URLs no longer expose gifts to
  uninvolved family members.

## [0.6.0] — 2026-10-08

### Added

- **Clean, shareable URLs for every screen.** The dashboard, wish list, families,
  reservations, history, search and profile each have their own address
  (`/dashboard`, `/wishes`, `/families`, `/reservations`, `/history`, `/search`,
  `/profile`), and so do a family (`/families/:id`), a relative's list
  (`/users/:id/wishes`), a single wish (`/wishes/:id`) and a single reservation
  (`/reservations/:id`). Direct loads, reloads and the browser's back/forward
  buttons now go to the right place instead of always landing on the dashboard;
  a requested address survives signing in, and search keeps its text in the
  `?q=` query parameter so a search can be bookmarked or shared. Unknown or
  inaccessible ids resolve to a plain not-found state — never an error, and
  never a hint about why — preserving the existing rule that a reservation's
  beneficiary cannot distinguish "does not exist" from "hidden from you" ([#5](https://github.com/aileo/pensa/issues/5)).
- **A permalink for each wish.** A small icon next to any wish opens a focused,
  single-wish page at `/wishes/:id` with the same reserve/edit/delete actions
  already available there — no new permissions, just a narrower view that is
  easy to share.
- **Editing a wish after it was added.** Only the tags could be changed once a
  wish existed, so a mistyped link or a product that changed price meant
  deleting the whole entry and starting over. Wish owners and the curators of
  a managed list can now update the link, image, description, price and tags
  from a *Modifier l'envie* form, and clear any of them back to empty. The
  name stays fixed forever — before and after a reservation — and nothing
  about an existing reservation changes when the other fields do.
- **Reordering a managed member's list.** A household admin curating a member
  without an account could only browse that person's wishes as a read-only
  grid — there was no way to put the most wanted gift first the way you can on
  your own list. Managed lists you curate now show the same draggable rows and
  up/down arrows as *Mes envies*, with the new order saved through the
  existing `/users/:id/wishes/order` endpoint. Reordering stays disabled while
  a tag, availability or price filter narrows the list, since saving a
  filtered subset would silently drop the hidden wishes from the order. It
  also waits for the full list to load again after clearing filters, and a
  failed save cannot roll back over a newer person, filter or refresh.

### Changed

- **API domain logic has its own services.** Family, wish and reservation
  rules now live separately from their HTTP adapters. Shared form fields and
  family-form parsing have also been extracted to make future changes easier
  to maintain without changing the app's behaviour.
- **Bug reports and feature requests use issue forms**, so reports arrive
  with the context needed to reproduce a problem or understand a proposal.

### Fixed

- **A gift given early no longer looks undone.** When a linked gift was marked
  *offert* well before the occasion itself — a birthday present bought and
  given weeks in advance, say — the dashboard still listed the occasion as
  needing a gift. Coverage now matches a linked reservation to the exact
  occasion it was created for (the recipient, the occasion's name and kind,
  its month and day, and the year), including completed gifts, instead of a
  blunt per-recipient check that ignored which occasion or year the
  reservation actually covered. Same-named fixed occasions on different dates
  stay distinct, and coverage is fetched in one query rather than expanding
  every historical gift.
- **Returning to a relative's list fetches it afresh.** Browser back/forward
  navigation cannot reuse stale list data after access changes; loading and
  inaccessible states remain distinct without exposing private information.

## [0.5.0] — 2026-09-30

### Added

- **A name day for members without an account.** The field existed on your own
  profile but nowhere for the people your household keeps a list for, so their
  *Fête* occasion could never be announced. *Ajouter un membre sans compte* now
  asks for it, and a new *Modifier la fiche* form reopens the whole record —
  first name, last name, date of birth and name day — so a forgotten date no
  longer means recreating the person. Household member listings carry `nameDay`
  for the caller's own household only, which is what lets the form prefill
  itself; the family listing still omits it.
- **Shortcuts to the lists your household keeps.** Reaching a child's list meant
  walking through *Ma famille*, finding them and opening their page. The
  dashboard now has a *Les listes que je tiens* section, and a row of shortcuts
  sits at the top of *Mes envies* and of any managed list, so one click switches
  between your own list and theirs.
- **Upcoming occasions open the list they concern.** Each occasion on the
  dashboard is now a button leading straight to the wish list of the person
  whose date is approaching, instead of a line of text you then had to go and
  look up by hand.

## [0.4.0] — 2026-09-30

### Added

- **A user guide, in French and English.** The documentation explained how to
  deploy and how to develop, never how to *use* the app. `docs/user-guide.md`
  and `docs/guide-utilisateur.md` walk through writing a list, occasions,
  reserving, the reserved/bought/wrapped/given tracker, off-list gifts,
  contributions, members without an account, history and the rule underneath
  all of it. It is the one bilingual document in the repository — the people it
  is written for are not the ones who read the API reference.
- **A documentation site**, built with VitePress and published to
  [aileo.github.io/pensa](https://aileo.github.io/pensa/) on every push to
  `main`. The home page is in French — the people the app is for read French —
  and carries the pitch already written on the landing page; `site/en.md` is
  the same page in English. The rest is the existing markdown:
  `site/scripts/collect.mjs` copies `docs/`, `AGENT.md` and `CHANGELOG.md` in
  and repairs the links that point outside `docs/`, so nothing is duplicated
  and everything stays readable on GitHub. The build fails on a dead internal
  link, which gives the documentation a check it never had. Preview it with
  `docker compose up site` on http://localhost:5175.

## [0.3.0] — 2026-09-30

### Added

- **Members without an account, managed by the household.** A child now exists
  in Pensa as a real person — date of birth, occasions, wish list — without
  being able to sign in. Any administrator of their household writes and curates
  their list, and the dashboard says so when that list is still empty. Nothing
  changes for the rest of the family: they see an ordinary list and reserve on
  it. Two routes end the arrangement, a claim code the person redeems from the
  sign-in screen, or credentials an administrator sets on the spot; once
  independent, they or an administrator can move them out into their own
  household, automatically attached to the same families.
- **A first account can be created from the environment.** Set the `BOOTSTRAP_*`
  variables and the account, its household and optionally its family exist the
  moment the instance answers — no sign-up form to fill in, so an instance can
  be deployed from a script. It only ever runs on an empty database, so
  restarting or upgrading never touches a live instance.
- **`compose.stable.yaml`**, a two-line overlay naming the latest published
  release. `latest` follows the `main` branch and therefore carries unreleased
  code, so production should not use it. The version is written out rather than
  hidden behind a moving tag: upgrading starts by downloading the file again
  and reading the diff, and every release updates those two lines. Used
  together with the main file:
  `docker compose -f compose.prod.yaml -f compose.stable.yaml up -d`.

### Changed

- **The database connection is built from the `POSTGRES_*` variables** when
  `DATABASE_URL` is not set. `compose.prod.yaml` no longer repeats the
  credentials in a hardcoded URL, so changing `POSTGRES_PASSWORD` is enough —
  previously the database accepted the new password while the API kept sending
  the old one. A generated password containing `@`, `/` or `:` also no longer
  needs percent-encoding. `DATABASE_URL` still takes priority, for managed
  databases.
- **`.env.example` now documents every variable**, for development and
  production alike, with every line commented out so copying it changes nothing.
  The deployment quickstart downloads it alongside the Compose files.
- `docs/deployment.md` lists every environment variable the app reads, grouped
  by what they configure, and the README gained a copy-paste production
  quickstart.

### Fixed

- **Logging in over plain HTTP works.** The session cookie was marked `secure`
  whenever the image ran with `NODE_ENV=production`, which is always, so a
  browser reaching an instance that has no TLS in front of it silently refused
  to send it back: the sign-in appeared to succeed and every page then asked for
  a login again. It now follows the scheme the request actually arrived on.
- **The `arm64` images are published again.** Both images ran their Node build
  step under emulation, and the web build — Vite and Tailwind, which rely on
  native binaries — became slow enough that the release job never finished and
  held every later release behind it. The build stages now run on the builder's
  own architecture, which they can because they only emit JavaScript and static
  files, and the release job gives up after thirty minutes instead of hanging.

## [0.2.0] — 2026-09-30

**Registration is now invitation-only by default.** If you are upgrading an
instance that people were signing up to freely, set `OPEN_REGISTRATION=true` to
keep the previous behaviour. The first account of an empty database is always
allowed, so a new instance can still be set up.

### Fixed

- **Account creation behind a reverse proxy no longer fails with a 403**
  *Origine interdite*. The API now recognises the address a request was actually
  made to, from the headers the proxy already sends, instead of requiring
  `WEB_ORIGIN` to be set to the exact public URL. `WEB_ORIGIN` remains available
  as an optional allowlist, and now accepts several origins separated by commas.
  When an origin is refused, the API logs the one it received next to the one it
  expected.
- **Rate limits count each visitor again.** Behind a proxy they were counted per
  proxy, which meant one person fumbling their password consumed the login
  budget of everyone else. The new `TRUST_PROXY` variable, `1` by default, says
  how many proxies sit in front of the API.
- The web image no longer overwrites `X-Forwarded-Proto`, which made an HTTPS
  site look like plain HTTP to the API.

### Added

- `OPEN_REGISTRATION` opens sign-up to anyone without an invitation code.
- **An invitation code at registration can now be a family code**, not only a
  household one. The newcomer gets a household of their own, already attached to
  the family. Previously a family code could only be used by someone who already
  had an account, which would have made a closed instance impossible to grow.
- `GET /api/config` reports whether registration is open, so the sign-in page
  asks for a code instead of refusing a filled-in form.

## [0.1.0] — 2026-09-30

First public release. The app is usable end to end and the images are published,
but it has not yet run for a full gift season — hence `0.x`.

### Organising gifts

- **Wish lists** with a title, a description, a link, a price and a priority.
  Link previews fetch the title, the image and the price from the merchant page.
- **Households and families.** A household groups the people who live together;
  a family connects households. Two kinds of invitation code, one to join a
  household, one to join a family — and a family join needs the household's
  consent.
- **Occasions**: birthdays, name days and Christmas, each recurring on its own
  date, listed chronologically with the age reached for birthdays.
- **Reservations** with a progress tracker — reserved, bought, wrapped, given —
  each step being a concrete thing left to do. A reservation can cover several
  occurrences at once.
- **Off-list gifts**, for what was thought of outside anyone's list, optionally
  made visible to the family so others can join in.
- **Contributions**: ask to share the cost of a gift someone else reserved; the
  owner of the reservation accepts or declines.
- **History** of what was given, and **search** across the families you belong to.

### The rule the whole app is built on

You never see what is meant for you. The API answers `404` rather than `403`, so
the absence itself gives nothing away — no "you are not allowed to see this",
which would already be a hint.

### Interface

- French and English, switchable, detected from the browser on first visit.
- A warm rosewood, terracotta and sage palette, with every dark step chosen on
  measured WCAG contrast rather than by eye.
- Icons illustrating actions and screens; colour is never the only clue.
- A scrollable landing page that explains what the app is for before asking for
  an account.

### Running it

- Two images published for `linux/amd64` and `linux/arm64`:
  `ghcr.io/aileo/pensa-api` and `ghcr.io/aileo/pensa-web`.
- `compose.prod.yaml` for a one-command deployment; the web image proxies
  `/api`, so a single port is exposed.
- Migrations are applied by the API at startup, in development and production
  alike.
- `GET /api/health` for monitoring, wired to both Docker health checks.

### Documentation

[Features](docs/features.md), [deployment](docs/deployment.md),
[development](docs/development.md), [API](docs/api.md),
[design system](docs/design-system.md), a [manual testing guide](docs/testing-guide.md),
[how to contribute](docs/CONTRIBUTING.md) and the [house rules](AGENT.md).

### Honesty

This release was written by an AI agent under human direction. The
[README](README.md) says so in full, and says what it means for you.

[0.8.0]: https://github.com/aileo/pensa/releases/tag/v0.8.0
[0.7.0]: https://github.com/aileo/pensa/releases/tag/v0.7.0
[0.6.0]: https://github.com/aileo/pensa/releases/tag/v0.6.0
[0.5.0]: https://github.com/aileo/pensa/releases/tag/v0.5.0
[0.4.0]: https://github.com/aileo/pensa/releases/tag/v0.4.0
[0.3.0]: https://github.com/aileo/pensa/releases/tag/v0.3.0
[0.2.0]: https://github.com/aileo/pensa/releases/tag/v0.2.0
[0.1.0]: https://github.com/aileo/pensa/releases/tag/v0.1.0
