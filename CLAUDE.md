# PomoDRIVE

Pomodoro timer and planner. One Next.js codebase ships as the website, the
Android/iOS apps (Capacitor) and the Windows/macOS/Linux apps (Electron).
README.md has the commands.

## Add a feature once, ship it everywhere

- Build features in `src/` (pages in `src/app`, components, hooks, API routes
  in `src/app/api`). The website deploys them directly; the apps pick them up on
  the next `npm run build:static` plus native build.
- Call the API with relative paths (`fetch("/api/...")`, `apiJson("/api/...")`).
  Inside the apps `src/lib/platform.js` redirects those to the server
  automatically, so feature code never checks the platform.
- Pages must stay static-exportable: client components, no dynamic route
  segments (use query params, e.g. `/tasks/routine?projectId=`), `useSearchParams`
  wrapped in `<Suspense>`, no server actions, no `next/headers` in pages.
- Anything that differs per platform (browser vs native APIs) goes through
  `src/lib/platform.js` (`getPlatform()`, `openExternal()`, `onDeepLink()`).
  Do not sprinkle `window.Capacitor` or `window.pomodrive` checks around.
- Sign-in uses `src/components/auth/SignInButton.jsx` everywhere. Do not render
  `GoogleLogin` directly outside that file and `/auth/native`.
- Server-only code stays in `src/app/api`, `src/lib/db.js`,
  `src/lib/authTokens.js`, `src/lib/sessionAuth.js`, `src/lib/mcp`,
  `src/lib/ai`, `src/lib/access/server.js`, `src/lib/access/admin.js`,
  `src/lib/access/connections.js`, `src/lib/usage`, `src/lib/news` (except `src/lib/news/client.js`,
  `schedule.js`, `kinds.js`, `locales.js` and `topicSuggestions.js`, which
  are shared with the browser), `src/lib/notebook/server.js`,
  `src/lib/business/server.js`, `src/lib/notebook/postsServer.js`,
  `src/lib/notebook/playlistsServer.js`,
  `src/lib/notebook/r2.js`, `src/lib/notebook/webResearch.js`, `src/lib/integrations`, `src/models` and
  `src/proxy.js`; the static export drops `src/app/api` and `src/proxy.js`.
  Never import those modules from a page or component.
- Routes that hold private data verify the session JWT with
  `await requireUser()` from `src/lib/sessionAuth.js` rather than trusting
  the `user-id` header. It accepts only tokens carrying the
  `purpose: "session"` claim that `issueSessionToken()` sets, rejects
  sessions revoked from the admin page, and refuses features the caller's
  plan lacks (see "Roles, plans and feature gating").

## Notebook

- Data: `NotebookFolder` (nested through `parent`), `NotebookDocument`
  (a note: `tabs[]` with `parent` for subtabs, up to three levels) and
  `NotebookSettings` (one per user: the Brain subjects and saved views).
  Routes live in `src/app/api/notebook/*`; the shared rules (limits, DTOs,
  tab-tree checks, derived fields) in `src/lib/notebook/server.js`.
- Tab content is HTML from the editor. The browser sanitises it with the
  allow-list in `src/lib/notebook/sanitize.js` on load and before save;
  the server only strips scripts/handlers (`stripDangerousHtml`). Extend
  the allow-list rather than bypassing it.
- Saving a tab recomputes `preview`, `wordCount` and `links` (titles
  written as `[[Note title]]`) in `deriveDocument()`, so lists and the
  Brain graph never load tab contents. Keep new derived fields there.
- The suggested subjects every notebook starts with are in
  `src/lib/notebook/subjects.js`; `ensureSettings()` seeds them once per
  user. The rest of `src/lib/notebook` (`client.js`, `subjects.js`,
  `text.js`, `tree.js`, `sanitize.js`) is shared with the browser.
- The page keeps its state in the query string (`?view=`, `?folder=`,
  `?doc=`, `?tab=`, `?subject=`) so links and reloads keep their place.
  `NotebookApp` only maps the URL onto `NotebookWorkspace({ params,
  setParams })`, which holds the notebook itself; never read the router
  inside the workspace or its children.
- The floating notebook (`QuickNotebook`, mounted once in the root layout)
  is a button at the bottom right of every signed-in screen except the
  notebook itself. It opens `NotebookWorkspace` in a window with its place
  kept in its own state (`patchParams()` from `src/lib/notebook/client.js`),
  so the page underneath never navigates. The workspace is loaded with
  `next/dynamic` on first open, keeping it out of every screen's bundle.
  Notebook dialogs sit at z-70 so they open above the window (z-65).
- The editor turns "- " or "* " at the start of a line into a bulleted list
  and "1. " into a numbered one (`autoList()` in `RichTextEditor`, run on
  input, not keydown, because phone keyboards do not report the key).
- Besides the note views the sidebar has two of its own: `?view=quotes` and
  `?view=posts`. Both load their own lists (they are not part of
  `GET /api/notebook`, which only returns their `counts`), so a big
  collection never slows the notes down.

- Layout: the title row holds the sections, Notes · Saved · Quotes
  (`SectionTabs`). Only Notes has the column: All notes | Brain with the
  search icon and saved views on top (`NotesModeBar`), then foldable
  sections (`FoldSection` in `notebookUi.jsx`, folds kept per device):
  Areas (each Planner area's folder, open), Subjects (folded by default),
  Folders, No folder. All
  notes itself shows the same sections (a group per subject with notes, a
  note with two subjects in both); one subject, one folder, a saved view and
  search results stay plain lists.
- **Subjects** are topics, folders are places: a note has one folder and
  any number of subjects. The column lists the subjects after the areas
  (`SubjectList`): opening one is All notes filtered by it (`?subject=`),
  its chevron shows its notes in place, "+" makes one and opens it, and a
  note (tree row or card, the shared `DRAG_TYPE` from `FolderTree`) dropped
  on a subject gets it without moving. Do not make a folder per subject.
- **AI notes** (feature `ai_notes`, in no plan yet, so admin only): "Plan
  with AI" on a subject (`AiOutlineDialog`, `POST /api/notebook/ai/outline`)
  suggests its fields and sub-fields; the user edits them, then
  `POST /api/notebook/documents/structure` creates a note per field (sub-fields
  as tabs) or one note with a tab per field. "Write with AI" in a note
  (`AiWriteDialog`, `POST /api/notebook/ai/draft`) drafts the open tab from
  the note, its tab path and the other tab titles; the editor adds it below
  the text or replaces it and saves it like typing. The AI routes store
  nothing. "Search the web" retrieves pages through MCP first
  (`researchTopic()` in `src/lib/notebook/webResearch.js`, server only); the
  model writes from them and cites ids, which become a Sources list. The
  model returns limited Markdown, turned into note HTML by
  `markdownToNoteHtml()` in `src/lib/notebook/aiNotes.js` (shared, tested in
  `tests/notebook-ai-notes.test.mjs`), which escapes everything; prompts
  live in `src/lib/ai/notes.js`.

## Quotes

- A `NotebookQuote` (text, author, source, origin, verified, active) belongs
  to a `NotebookQuoteAuthor` through `authorKey`, the normalised name from
  `authorKey()` in `src/lib/notebook/quotes.js`. Switching an author off
  takes all of its quotes out of the dashboard machine without deleting
  anything; a single quote can be switched off on its own.
- `GET /api/notebook/quotes?scope=active` is what the dashboard asks for:
  active quotes of active authors, and nothing else. The shared rules and
  the built-in quotes are in `src/lib/notebook/quotes.js` (browser too), the
  DTOs and the duplicate check in `quotesServer.js` (server only).
- The dashboard shows `QuoteSlotMachine` (`src/components/quotes`) under the
  greeting, every day rather than only once the day's blocks are done: a
  reader with no week plan would otherwise never see it. It shows only the
  reader's own active quotes, never stand-ins: the page asks for them first
  and passes `quotesReady`, so the window says it is loading rather than
  spinning on something else, and with none switched on it says so and
  offers the notebook. `DEFAULT_QUOTES` is shown nowhere any more (the
  speech route still accepts one). On load it shows one quote at random;
  it only spins when the lever (or Spin) is pulled (`autoSpin` is off by
  default).
- The window is always the same height: a quote is clamped to two lines
  (four on a phone, where the slot machine keeps only its left reel)
  (`QuoteBody` measures the overflow) and a longer one gets a More/Less
  toggle, `expandedFrame`, which lets the window grow until the next quote.
  The header row holds the view switch (`QUOTE_VIEWS`: slot machine or
  gallery, the `quotesView` preference in `src/lib/dashboardSettings.js`,
  also under Settings > Dashboard), an expand button that opens the browser
  and a gear that goes to the notebook (`onManage`). The gallery steps
  through the list in order with the arrows, a swipe or the arrow keys; the
  reels and the lever belong to the slot machine.
- Whether it is there at all is a device preference,
  `src/lib/dashboardSettings.js` with `useDashboardSettings()`, set under
  Settings > Dashboard. Follow that module for any further dashboard
  preference rather than adding one to the timer or week settings.
- AI suggestions go through `POST /api/notebook/quotes/suggest` (feature
  `ai_quotes`, session JWT). It takes an author, optionally a `work` (a book,
  essay or speech) to take the quotes from, and a theme; a named work also
  becomes the search and the fallback `source`. Nothing is stored: the browser
  reviews the candidates and posts back the ones the user keeps. With `useWeb` the MCP
  layer retrieves pages first (`src/lib/notebook/quoteResearch.js`) and the
  model may only quote from them; `src/lib/ai/quotes.js` then checks every
  quote verbatim against the page it cites and the route drops the rest.
  Without material the model answers from memory and every quote is stored
  `verified: false`, which the UI shows. A 429 from OpenAI is the account's
  own rate limit: `chatJson` waits and retries, and what is left reaches the
  browser as `retryAfter` seconds rather than a bare failure. Editing a quote's words clears the
  flag, because they are the user's words then, not the source's.
- The save route never takes `verified` from the browser. The suggest route
  signs its finding (`issueQuoteProof()`) and the save route checks that
  signature, so the badge cannot be claimed by a hand-made request. It says
  "found on the page", which is what was actually checked: the words appear
  on the page cited. A quote-listing page can still attribute them to the
  wrong person, so do not upgrade that wording to a claim of authorship.
- The expand button on the full-size machine opens the quote browser
  (`src/components/quotes/QuotesPlayer.jsx`), laid out like the notebook's
  Quotes view: authors in a side navigation (chips on phones), a search box,
  one quote at a time on a stage, the quotes as cards below to jump around,
  and an auto mode that moves on at reading pace or reads each quote aloud.
  The compact machine in the notebook has no expand button, view switch or
  gear (`expandable` defaults to `!compact`; `onViewChange` and `onManage`
  are null there), because the notebook already lists every quote.
- Voices: "Device" is the browser's own speech synthesis (free, offline);
  "AI voice" is the `ai_voice` feature (premium), drawn locked with the
  Premium badge for anyone else. `POST /api/notebook/quotes/speech` only reads
  a quote the reader has, or a built-in one, looked up on the server: never
  text from the request, so it cannot voice arbitrary words. Every clip is
  kept in `QuoteSpeech` by model, voice and words, so a quote is paid for once
  per voice, and a reader can have at most `QUOTE_VOICE_DAILY_LIMIT` (200)
  new clips made a day; kept clips always replay. The model is
  `OPENAI_TTS_MODEL` (default `gpt-4o-mini-tts`, whose cost row is in
  `src/lib/usage/track.js`); the voices are `QUOTE_VOICES` in
  `src/lib/notebook/quotes.js`, narrowed by `voicesForModel()` for the older
  tts-1 models. Browser helpers, including the silent-clip unlock phones need
  before sound can start from a timer, are in
  `src/lib/notebook/quoteVoice.js`.
- In the player, the voice the reader picks is remembered; a voice that fails
  mid-session is replaced for that session only (`voiceFallback`), never
  saved over the pick. "Read this one" starts from the tap itself rather than
  from an effect, and the order is kept with the list it was built for, so
  closing, reopening and picking an author never put a stale quote on stage.

## Saved posts

- **Saved** (`?view=saved`, `src/components/notebook/SavedView.jsx`) is one
  grid of both kinds: posts (shared, uploaded, linked) and Instagram
  bookmarks, newest first (pinned posts on top). Filters: All · Shared ·
  Instagram saves, the platform, a search, and a playlist. It reuses
  `PostTile`/`PostEditor` (PostsView) and `BookmarkCard`/`asPost`/`ExportSteps`
  (BookmarksView) and `PostViewer`; PostsView and BookmarksView remain as
  components but are no longer views of their own.
- **Playlists** (`NotebookPlaylist { user, name, order, lastUsedAt,
  legacyFolder }`): a post or a bookmark is in any number of them
  (`playlists: [ObjectId]` on both, indexed), like songs. Routes:
  `/api/notebook/playlists` (GET with member counts, POST, PATCH rename or
  `{ order }`, DELETE removes only the playlist) and
  `POST /api/notebook/playlists/members` (`{ posts?, bookmarks?, add?,
  remove? }` in bulk, or `set` for exactly these). Pure rules in
  `src/lib/notebook/playlists.js` (tests in `tests/playlists.test.mjs`).
  Bookmark folders become playlists once per folder (`ensurePlaylists()`,
  run by the playlists GET; `legacyFolder` stops it running twice); the
  folders and `NotebookBookmark.folder` are kept, nothing is deleted.
- **"Save to…"** (`src/components/notebook/SaveToSheet.jsx`): after anything
  is saved (an Android share, the web app's `/share`, an upload or a link in
  Saved) the post is already stored; the sheet only edits its title and picks
  playlists (most recently used first, ＋ New playlist inline; Skip keeps it
  as is). It opens through `openSaveTo({ kind, item, onDone })`
  (`src/lib/notebook/saveTo.js`, a window event) and `SaveToHost`, mounted by
  `NativeBridge` in the root layout on every platform. A bottom sheet on
  phones, a dialog from `sm`.
- **Titles**: a post created with a link and no title gets one on the server
  (`suggestTitle()` in `src/lib/notebook/postTitle.js`, at most ~4 s, never
  blocking the save): the text the sharing app sent (`fromShare: true`), else
  YouTube/TikTok/X oEmbed, else "@account reel" from the link, else
  "<Platform> · <date>". Instagram pages are never fetched. Tests in
  `tests/post-title.test.mjs`.
- A `NotebookPost` is an image, a video or just a link the reader kept from
  Instagram, TikTok and the rest. Platforms, media types, the upload chunk
  size and the browser-side helpers live in `src/lib/notebook/posts.js`
  (shared); thumbnails and drop/paste handling in `media.js` (browser only,
  it uses canvas); the storage rules in `postsServer.js` (server only).
- Files are stored in Mongo, not on a disk a serverless host does not have:
  `NotebookPostFile` holds the metadata and `NotebookPostChunk` the bytes in
  `UPLOAD_CHUNK_SIZE` pieces, so every request stays under the 4.5 MB body
  limit. The browser starts an upload, PUTs the pieces and only then creates
  the post (`src/lib/notebook/postUpload.js`). Limits come from
  `NOTEBOOK_POST_MAX_MB` and `NOTEBOOK_POSTS_QUOTA_MB`.
- Thumbnails are made on the device before the upload, so the grid loads
  small JPEGs and the server never decodes anything.
- A post holds up to `MAX_POST_FILES` (12) files: `NotebookPost.files[]`
  (`{ file, thumb, kind, width, height, duration }`), e.g. a link plus its
  screenshots. files[0] is mirrored into the older `file`/`thumb`/`kind`/size
  fields (`fieldsForFiles()`), and posts saved before `files` existed are read
  through `postFiles()` (`src/lib/notebook/postFiles.js`, pure, tested). Always
  go through those two; never read `post.file` alone for "the post's media",
  and check a file is unused with `fileInUse()` (it looks at `files` too).
  The viewer's strip adds files (`POST /api/notebook/posts/files`) and removes
  one (`DELETE … { id, index }`); the last file of a post without a link
  cannot be removed (delete the post instead).
- R2: with `POMODRIVE_R2_ACCOUNT_ID`, `POMODRIVE_R2_ACCESS_KEY_ID`,
  `POMODRIVE_R2_SECRET_ACCESS_KEY` and `POMODRIVE_R2_BUCKET` (default
  `pomodrive-files`, a bucket of PomoDRIVE's own) set, a finished upload moves
  from the chunks to `posts/<userId>/<uuid>` in the bucket
  (`storeCompletedFile()` after the last chunk; on any failure it stays in the
  database and works). `NotebookPostFile.storage` ("db" | "r2") and `key` say
  where a file is, and `streamFor()` reads from there, ranges included; the
  env never decides that for an existing file. Deleting a file deletes its
  object. `scripts/move-post-files-to-r2.mjs` moves older files (dry run, then
  `--apply`; resumable).
- `<img>` and `<video>` cannot send the session header, so media is served
  by `/api/notebook/posts/file` against an HMAC in the URL (`mediaUrl()`),
  which also answers byte ranges so videos seek. The owner is part of what
  is signed and is checked again when the file is loaded, so a link that
  leaks cannot be pointed at anyone else's media. It is the one notebook
  route without `requireUser()`; never widen it to serve anything the
  signature does not name.
- A link post from YouTube, Vimeo, Instagram or TikTok plays inside the
  viewer: `embedFor()` in `src/lib/notebook/posts.js` turns the link into a
  player URL (and, for YouTube, a thumbnail for the grid); anything else
  still opens in the browser. A new host needs three things: a case in
  `embedFor()`, its player host in the `frame-src` of `next.config.mjs`, and
  a check in the desktop app. YouTube refuses frames without an http(s)
  referrer ("Error 153"), so `native/desktop/main.js` names the website
  (`POMODRIVE_WEB_URL`) as the referrer of YouTube requests; the iOS app's
  capacitor:// origin has no such fix.
- Media URLs are relative, and only `fetch` and axios are redirected inside
  the app shells, so every `src` goes through `apiUrl()` from
  `src/lib/platform.js`. Forget that and the picture is simply missing in
  the phone and desktop apps while the website looks fine.

## Bookmarks

- `?view=bookmarks`: the posts saved on Instagram. Instagram has no API for
  them, so they come from the "Download your information" export: the reader
  drops the ZIP (or `saved_posts.html` / `.json` from inside it) and
  `readExport()` in `src/lib/notebook/bookmarkImport.js` (browser only:
  DOMParser, DecompressionStream) reads it on the device. Only the list of
  posts is sent, in batches of `BOOKMARK_LIMITS.batch`, to
  `POST /api/notebook/bookmarks`. The HTML parser goes by the row labels
  (URL, Caption, Name, Username), never by Meta's generated class names.
- A `NotebookBookmark` is keyed by (user, shortcode), so a newer export adds
  what is new and refreshes the rest. Removing one marks it `dismissed`, so
  the next import does not bring it back; "Delete all" really deletes.
- In Saved, an import goes into a playlist instead (`POST /api/notebook/bookmarks
  { playlist, items }`, a new one named after the account by default) and
  bookmarks are organised by playlists; what follows about folders is the
  older Bookmarks component, still backed by the same data.
- Bookmarks live in flat `NotebookBookmarkFolder`s, usually one per account
  (the import dialog suggests the account the export names, "Generated by
  <account>" or the ZIP name, and picks its folder when one has that name).
  An import only files posts that are in no folder yet; it never moves a
  post out of another folder. Deleting a folder either deletes its
  bookmarks for good (`bookmarks: "delete"`; re-importing brings them back)
  or leaves them in no folder (`"keep"`). Folder routes are
  `/api/notebook/bookmarks/folders`; moving is `PATCH /api/notebook/bookmarks
  { ids, folder }` and removing `DELETE { ids }`, both in pieces of
  `BOOKMARK_LIMITS.ids`.
- Which folders are collapsed is a device preference in localStorage
  (`pomodrive.bookmarks.collapsed`), not stored on the folder. Selection mode
  ("Select", or "Select" / "Select all in folder" from a menu) turns card
  clicks into ticks, shift-click ticks a range of what is on screen, and the
  bar moves or removes the selection; Escape leaves it.
- Cards show Instagram's own embed page (`instagramEmbedUrl()`), drawn at
  `EMBED_WIDTH`, shifted up past its header and scaled, so only the media
  shows. It is mounted when the card nears the screen and takes no pointer
  events; the card opens `PostViewer` with the full player. Previews never
  come from fetching Instagram pages on the server: that is scraping, and
  Instagram blocks it.

## Integrations (Movez Studio)

- Movez Studio reads an account through the **Movez hub**, with no key:
  Studio signs a hub service token (`typ: "svc"`, 5 minutes, audience
  `pomodrive`, `scope: ["inspiration:read"]`, the Studio user's `email`),
  verified with `verifyHubServiceToken()` (`src/lib/hub-client.mjs`, needs
  `HUB_ISSUER` + `HUB_AUDIENCE`, as `/api/hub/status`). The token is not
  single-use: Studio reuses one for a list and its thumbnails.
- `requireStudioHub()` (`src/lib/integrations/server.js`) wires the lookups to
  `authorizeStudio()` (`src/lib/integrations/studioAuth.js`, pure, tested):
  the account read is the one whose email matches (case-insensitive), or one
  that listed that Studio email, and only while its switch is on. Answers:
  401 `bad_token` (no/invalid token, wrong scope, no email), 404
  `no_account`, 403 `not_allowed` (switch off), 403 `plan` (no notebook
  feature). It never accepts a session JWT, and `requireUser()` never
  accepts a hub token.
- Consent is `StudioConnection` (`enabled`, up to 3 extra `studioEmails`,
  `lastReadAt` written at most once a minute), set in Settings → Connections
  (`src/components/settings/ConnectionsSettings.jsx`, routes
  `GET/PUT /api/integrations/studio/settings`).
- Movez Studio reads saved posts and Instagram bookmarks as inspiration:
  `GET /api/integrations/studio/inspiration?cursor=&limit=&kind=` (one list,
  newest first: a post by createdAt, a bookmark by savedAt else createdAt;
  dismissed bookmarks left out), plus `/thumb?id=post:<id>&index=<n>` and
  `/file?id=post:<id>&index=<n>` for a post's thumbnail and original upload
  (`index` defaults to 0). A post item's `files` lists every file as
  `{ index, media, width, height, duration }`, and every item has `playlists`
  (names, in its own order). The item
  shape, the order and the cursor are pure functions in
  `src/lib/integrations/studioItems.js` (tests in `tests/integrations.test.mjs`);
  the Studio side is coded against that shape, so change both together.

- **Areas ↔ Studio organizations**: an area (`Project`) has `studioOrg`
  (a movez-studio org id, or null), set on the area page (`StudioPill` in
  `src/components/planner/StudioAreaLink.jsx`, PATCH `/api/projects`) or by
  Studio when it creates an org: `POST /api/integrations/studio/areas
  { orgId, name }` (hub token with scope `areas:write`, `AREAS_SCOPE`;
  feature `planner`) keeps the area already connected, else connects a
  same-name area without an org, else makes one. Every Studio feature here
  is per account and needs "Allow Movez Studio" on: `studioOrgsFor()`
  (`src/lib/integrations/studioOrgs.js`) answers `not_connected` otherwise,
  and asks the status feed for the own email, then the extra Studio emails.
  `GET /api/studio/orgs` (planner) and `GET /api/business/studio` both use
  it. The org's `profile` (mission, vision, values, functions…) is Studio's,
  shown read only (`StudioDetails`); function ids are in
  `src/lib/business/functions.js`, the same list as Studio's.
- **Studio work on projects**: a Studio campaign or agent job can name a
  PomoDRIVE project (`pomodriveProject { id, name }` there). Studio lists
  the projects through `GET /api/integrations/studio/projects?org=` (hub
  token, scope `projects:read`, `PROJECTS_SCOPE`): the projects of the areas
  whose `studioOrg` is that org, open ones first, then those done in the last
  90 days. The links come back in the status feed as `orgs[].linked`
  (`{ kind: campaign|job, id, title, status, done, url, project }`), and the
  area page shows them on each project card (`StudioWork` in
  `ProjectPageView`). Nothing is copied or stored here.

## Sharing to PomoDRIVE

- Android: PomoDRIVE is in the share sheet for links, text, images and videos
  (intent filters in `native/android/.../AndroidManifest.xml`,
  `@capgo/capacitor-share-target`). `onShareReceived()` and `readSharedFile()`
  in `src/lib/platform.js` hand the share to `NativeBridge`, which saves it
  with `saveShare()` (`src/lib/notebook/shareSave.js`): one share is ONE post,
  the shared link as its source and every image or video as its files
  (`planShare()`, up to `MAX_POST_FILES`), a link alone a link post. It is
  saved at once (with `fromShare`, so the server can title it), then the
  "Save to…" sheet opens over whatever screen is up.
  `sharedLinkPost()` (`src/lib/notebook/share.js`, shared) picks the link out
  of what apps send ("text https://…", the title apart, and so on).
- The installed web app has a GET `share_target` in `site.webmanifest`
  opening `/share`, which saves the link, opens Saved and the "Save to…" sheet. Files are not taken
  there (that needs a service-worker POST handler).
- iOS needs a Share Extension target (Xcode: File → New → Target → Share
  Extension, an App Group shared with the app, and the extension code from the
  plugin's README writing the shared items to the group); until then iOS has
  no share entry. The web code needs no change for it.

## Business

- The classic Business page (six phases) and Business v2 are **retired**
  (2026-12-20): their screens were removed, Operations → Areas replaced
  them, and `?section=business|business2` and `/business` redirect there.
  The models, routes and data below stay, because the Plan, the areas'
  ideas and the area page's planning windows still use them; old checklist items
  that were not moved still count in the Plan, and the area ⋯ modal offers
  "Move them into this area" (`/api/business/move`). What follows about
  the phase screens is history: there is no UI for phases, metrics or loops.
- Admin only for now: the `business` feature is in no plan (see "Roles,
  plans and feature gating"). Everyone else gets the Plan as a
  plain timeline of typed dates, no ideas
  ("+ Idea", the area Inbox, Idea on `/capture`), no planning windows on
  the area page and 404s from `/api/business/*`. Opening ideas to everyone
  means ticking `business` for a plan, or moving `/api/business/ideas*` to
  the `planner` feature in `featureForPath()`.
- A `Business` owns six `BusinessPhase` documents (define, build, launch,
  operate, measure, improve), the `BusinessWorkItem` documents under them,
  `BusinessDependency` edges between work items ("`item` cannot start before
  `dependsOn` is completed"), `BusinessMetric` numbers and a
  `BusinessActivity` log. Routes live in `src/app/api/business/*` (the
  business itself, `/items`, `/dependencies`, `/metrics`, `/loops`) and
  verify the session JWT; DTOs, ownership checks, the snapshot and the seed
  are in `src/lib/business/server.js` (server only).
- Nothing about progress or status is stored. A work item keeps
  `not_started`, `in_progress` or `completed`; **blocked**, **ready**, phase
  progress and status, overall progress and the next actions are derived by
  `summarize()` in `src/lib/business/engine.js`, pure functions shared by the
  routes (which answer 409 `{ code: "blocked", blockers }` to starting
  blocked work, and `{ code: "cycle" }` to a circular prerequisite) and the
  browser (which recomputes the whole page the moment an item changes). Put
  a new rule there, never in a component or a route, and never add a stored
  percentage. Progress counts completed work only: in progress is not half.
- The phases are not a wizard. A prerequisite always names a work item, not
  a phase, so later phases open up piece by piece. Do not add a "Next"
  button or gate a phase workspace behind another phase.
- The six phases, their areas, the statuses, business types and limits are
  data in `src/lib/business/phases.js`; what a new business starts with (work
  items, the prerequisites between them, which business types get which) in
  `blueprint.js`; metric defaults and formatting in `metrics.js`. All three
  are shared with the browser. The blueprint is copied when a business is
  created, so editing it never changes an existing business.
- The cycle is continuous: `Business.loops` holds improvement loops, each a
  chain of one work item per phase (`BusinessWorkItem.loop`), created by
  `POST /api/business/loops`. 100 % shows the prompt for the next loop, never
  a "finished" screen.
- **Areas** is the first and default section of Operations
  (`src/components/areas/AreasApp.jsx`, feature `planner`): it owns the
  areas, projects, tasks and goals data and handlers, and shows
  `AreasOverview`, the Timeline or `ProjectPageView`
  (`?view=overview|plan|area&area=<id>`). With the `business` feature the
  Timeline's Areas level is what Areas opens (no `view`), the levels are in
  the URL (`?view=projects|tasks`), and neither Timeline nor Overview is in
  the nav (`?view=overview` still opens it); everyone else starts on the
  Overview and reaches the Timeline with `?view=plan`. Those views and the areas are
  listed in the Operations sidebar under "Areas" (`AreasNav`, drawn through
  a portal into the `operations-subnav` slot of the Operations page); phones,
  which have no sidebar, get them as a row of tabs.
  It was the planner's Areas tab; old `/planner?tab=tasks` links redirect
  (`areasUrlFor()` in the planner page).
- **Operations** (`src/app/operations/page.js`, `SECTIONS`, the open one in
  `?section=`): Areas and Personal Budget, with a sidebar like the
  planner's (a tab strip on phones, scrolling sideways). The navbar tab is
  "Operations" and is gated by `budget` (everyone).
  The Inbox and Plan sections were retired (2026-12-21): `?section=inbox`
  opens Areas and `?section=plan` its Plan view.
- Planning on the area page (from Business v2): a project card's "Plan ·
  Schedule · Control" opens `ProjectStepsDialog` and a task window's "time
  & order" opens `TaskPlanningDialog` (`src/components/planner/ProjectSteps.jsx`,
  which reuse `ProjectView` and `TaskDialog` and load the business API
  themselves; admin only). A project's `kind` (project | quick job) is set
  in the ⋯ modal; the Area tab shows the linked business's link and "done
  by" date (`BusinessRow`).
- **Ideas live in their area** (no Inbox page since 2026-12-21): an idea
  (`BusinessIdea`, with `area`) is written down with the area page's
  "+ Idea" (`IdeaModal`) or on `/capture`, and waits in the area's **Inbox**,
  folded on top of the project list (`InboxGroup` in `AreaSplit`; Later and
  Dropped folded inside it). Opened, it shows on the right (`IdeaPane`:
  title, notes, tasks saved as they are typed) with Start, Later and Drop.
  The "+ Idea" window has the tasks too (`IdeaTasks`, with "Break down with
  AI") and "Start project", which saves the idea and goes straight to that
  form (from the overview: `startIdea` on `ProjectPageView`).
  Start opens the project form filled in from the idea; it plans the idea
  (`POST /api/business/ideas/plan`: a project of the area with its tasks),
  then saves the form's fields on the new project (`useAreaIdeas().start`
  in `src/components/areas`). Ideas stay `BusinessIdea`s, not projects, so
  their draft tasks never reach the calendar or any count. The Areas
  overview counts each area's ideas and lists ideas with no area (from
  before) to be filed. `BusinessIdea` stores only `inbox | planned | dropped`
  and `revisitOn`; later / active / done come from `ideaStateOf()`. An idea's
  `tasks` (with `after` = positions of earlier tasks) become tasks and
  their waits when it is planned.
  `/api/business/ideas/breakdown` asks the AI for tasks and stores nothing,
  like `/api/projects/suggest`. Remove tasks with `removeTask()`, which
  re-points `after`. `/capture` (no navbar, a fixed full-screen layer) is
  the quick note / idea page behind the manifest shortcuts "New note" and
  "New idea"; an idea there goes to an area (the last one used,
  `capture:area`).
- Estimates: a work item's `estimate` is three guesses in hours
  (`optimistic`, `likely`, `pessimistic`); expected time `(a+4m+b)/6` and
  spread `(b−a)/6` are derived (`expectedHours`, `estimateSpread`), never
  stored.
- Work in progress: the server refuses a 4th item in progress across all
  businesses (409 `{ code: "wip" }`) and planning a 3rd idea while 2 planned
  ideas have open work (409 `{ code: "wip_ideas" }`). Limits are
  `LIMITS.wipItems` / `LIMITS.wipIdeas` in `phases.js`.
- **Timeline** (Operations → Areas, `?view=plan`, `&only=<area>` shows one
  area; the code still says plan: `PlanApp`, `PlanGantt`; admin only: without the `business` feature the view is
  `TimelineView`, the typed dates alone): one Gantt chart of all open work.
  Two kinds of dates share it: the bars are worked out from the estimates,
  the thin line is the dates typed on the area, project
  or task (`dates`, `typedDates()` in `planGroups.js`). Always schedule
  everything (`planInputOf()`) and filter only what is drawn: one person's
  time is shared by all areas. The area page shows the same date per project
  ("Likely done 14 Jan · you said 6 Jan", `usePlanDates` + `LikelyDone`). `GET /api/business/schedule` returns the open items, their
  dependencies and `BusinessPlanSettings` (hours a day, working days,
  mode). The schedule is computed in the browser by `planSchedule()`: CPM
  per business (`criticalPath`, forward and backward pass, slack), then
  `soloSchedule` (one person, one task at a time, work in progress first,
  then least slack). The engine's `mode: "parallel"` is unused: bring it back
  by itself once tasks have an assignee, not as a switch. "Areas |
  Projects | Tasks" (the `level`, from `?view=`: none = Areas, `projects`,
  `tasks`; a switch changes the URL) sets how much
  shows: Areas puts the area cards over the chart and folds every area to
  its row (opened in place, `areasOpen`), Projects shows a project as one
  bar with its tasks folded (`blocksByGroup`), opened in place, Tasks opens
  all. The chart is `PlanGantt` (name | hours table,
  area colours with projects in shades, lines behind the bars for tasks that
  wait on others, zoom Days | Weeks | Months). Per device (`useStored` in
  PlanGantt): the lines show always or on hover (`usePlanLines`), and the
  zoom it opens in (`usePlanZoomDefault`); both are set in the Filter, the
  toolbar zoom only changes the visit. An area row is tinted in its colour
  (stripe on the left) with a bar from its first project's start to its
  last one's end, filled to its % done, the % in a pill at its end. Clicking a
  project (name or bar) or a task opens `ProjectModal`
  (`src/components/planner/area`, mounted by `AreasApp`, which owns the data
  and handlers): the area page's `ProjectPane` in a window, the task it came
  from pointed out; the chevron folds a project's tasks; closing it reloads
  the schedule (`version`). Non-admins' `TimelineView` opens it from a
  project too. In the Areas level only, the area cards sit above the chart (`PlanAreasRow`, from
  `areaSummaries()`: % done, open projects and tasks, likely date vs the
  typed one). Every area is listed (AreasApp passes `areas`, since the
  schedule leaves out areas with nothing to plan); clicking one opens its
  projects (`?view=projects&only=<area>`), an idle one opens its page; they wrap onto more rows. Tinted in the area colour, with icons for
  projects, tasks and the likely date; an idle area says "Everything done". `PlanApp` keeps the data,
  the filter and the dialogs, and gives the area rows their "done by",
  Speed up and Studio chips (`areaExtras`). The Filter button opens the area to show and
  the hours a day and working days, all as `Segmented` like Projects | Tasks;
  one area shown is a chip that clears it. The schedule also returns each
  area's `color` and each open project's `progress` ({ done, total,
  doneTitles }, the last 12 done tasks named) for the bars and their hover
  cards; rich hover cards use `useHoverTip()` (`src/components/ui/HoverTip.jsx`)
  rather than `title`. `workCalendar` turns
  hours of work into days. Nothing about the schedule is stored.
- **PERT dates**: every finish carries a sigma (hours) from the estimates'
  variances ((b − a) / 6)²: summed in solo order, or along the longest
  path in parallel (`pathVariance`). The 90% date is mean + `PERT_Z90` ×
  sigma. `Business.target` ("YYYY-MM-DD", set in Edit business or the
  Plan's "Done by" chip) gets `chance` = `chanceToFinish` against
  `workCalendar().hoursUntil(target)`.
- **Links out**: `Business.link` and `BusinessWorkItem.link` ({ label, href })
  point to where the work happens (movez-studio, Lexis admin). `linkInput`
  in `server.js` only accepts http(s) or same-site paths (`isSafeHref` in
  `src/lib/business/links.js`); `LinkField` / `OutLink` show and edit them.
- **movez-studio status** (read only): `GET /api/business/studio` asks the
  hub's `GET /api/v1/status?email=` (app key with scope `status:read`;
  `HUB_STATUS_URL`/`HUB_STATUS_API_KEY`, falling back to the news hub
  ones) via `src/lib/business/studioStatus.js`, cached a minute. A business
  maps to an org by `Business.studioOrg` (id, or "none"), else by name
  (`studioOrgFor` in `studio.js`). Not connected is not an error: the Plan
  just shows no Studio chip.
- **Crashing** (Plan → Speed up, when a done-by chance is under 90%):
  `crashPlan()` rushes a business's items one hour at a time where an hour
  of the 90% end costs least, re-running `planSchedule` each step.
  `BusinessWorkItem.crash` = { hours (fastest), cost (extra) }; without it
  the best case counts, at an unknown cost, tried last.
- **Areas → projects → tasks** (the model Business v2 introduced; its screen
  is now Operations → Areas). An **area** is a Planner `Project`
  (Lexis Hub, UniEuropeia, My tasks); a business may be linked to one
  (`Business.area`, one business per area). A **project** is a
  `ProjectMilestone` of the area, with `goal` and `kind` ("project": plan →
  schedule → control; "quick": a checklist, no schedule, not counted against
  `LIMITS.wipIdeas`). A **task** is a Planner `Task` of the area, optionally
  of a milestone, with `estimate`, `crash`, `waitsOn` (same area, no loops),
  `startedAt` (in progress = started, not completed; `taskStatusOf`),
  `topic` (the area's standing work: definition, legal… —
  `src/lib/business/topics.js`), `link`, `idea`, `movedFrom`. APIs:
  `/api/business/areas`, `/api/business/projects?area=`,
  `/api/business/tasks`, `/api/business/move` (classic work items → Planner
  tasks, non-destructive: `BusinessWorkItem.movedTo`). The project step is
  derived (`projectStepOf`); hours really spent come from timer sessions on
  the area whose tasks belong to the project (`minutesByProject`). The
  in-progress limit counts work items and started tasks together
  (`underWayFor`). Starting an idea creates a milestone + tasks in an
  area (`ideaKindOf` picks quick or project).
- `StatusPill` is `inline-flex` itself, so hide it with a wrapper
  (`<span className="hidden sm:inline-flex">`), not with `hidden` on the pill.
- The main menu now has six tabs, which do not fit beside the logo and the
  account below about 1100 px: `NavLink` in `src/components/Navbar.jsx` shows
  icons at `md`, labels at `lg` and both from `xl`. Check 768 px and 1024 px
  before adding a seventh.

## Personal Budget

- The other Operations section, feature `budget` (Free and Premium). A
  `BudgetEntry` is income, an expense or an investment with an amount, a
  category and two dates: `month` + `day`, when it belongs, and
  `payMonth` + `payDay`, when it is paid and counts. "Change pay date"
  (`PayDateDialog`) picks any date up to `BUDGET_LIMITS.maxDelay` months
  on; picking its own date clears `payDay`. Paid in a later month, it still
  shows in its own month as "Paying …", left out of the totals. Read the pay
  day through `payDayOf()`; dates show as `shortDate()` ("12 Nov").
  `done` is paid / received / done by type. Ticking `projected` income asks
  for the actual amount (`ReceiveDialog`): it becomes real income and the
  estimate is kept in `projectedAmount`; un-ticking puts it back to
  projected at the estimate, out of the left over. The route does it, the
  browser mirrors it.
- Expenses and money put aside have a `kind` (`KINDS` in categories.js):
  `bill` or `debt`, `investment` or `saving`. None stored is the type's
  first kind (`kindOf()`). Each pair counts as one type; `totalsOf()` also
  gives `bills`/`debt` and `investments`/`savings`, and the month lists
  them apart. Adding an entry offers `ENTRY_CHOICES` (Income, Bill, Debt,
  Investment, Savings).
- Income is green, expenses red, investments and savings blue: `SERIES`,
  `TYPE_BORDER`, `TYPE_TEXT` and `TYPE_DOT` in `budgetUi.jsx`, for charts,
  tiles, panels, rows and the choice labels alike. Every pick list is the
  app's `Dropdown` (`textClass` colours an option), never a `<select>`.
- Cash flow: `cashFlow()` gives a month day by day (money in and out on its
  pay day, the running balance from 0, a second balance with projected
  income); the Graphs view draws it. The year table adds the left over up
  month by month (`running` in `yearSummary()`).
- Totals are never stored: `monthSummary()`, `yearSummary()` and
  `totalsOf()` in `src/lib/budget/engine.js` (shared) derive them, always
  from `payMonth`. Projected income stays out of income and left over; it
  only shows as "+ … projected" and "if projected comes in".
- A repeating entry is a `BudgetSeries`: a template plus a rule
  (`src/lib/budget/repeat.js`, shared): every `interval` months from the
  month of `startDate`, on each of `days` (none: once, undated), until an
  optional `endDate`. `occurrencesIn()` is the one place that decides the
  dates; `describeRepeat()` says it in words. `materializeSeries()` gives
  each occurrence of a month that is looked at (up to `monthsAhead` ahead)
  its own entry, unique per (series, `occ`), `occ` being its ISO date or its
  month when undated, so each one is paid or moved on its own.
- A rule is changed from an entry on, never backwards (`applyRepeat()` in
  the entries route): a new interval or days start a new series on that
  entry's date and end the old one the day before (`endSeriesBefore()`); a
  new end date only edits the series; no rule makes the entry one-time.
  Deleting one occurrence marks it `skipped` (so it is not made again);
  "this and later ones" ends the series. `migrateBudget()` once per process
  turns series from before rules (`day`/`startMonth`/`endMonth`) into rules,
  gives their entries an `occ` and drops the old (series, month) index.
- Dates in the entry form: a one-time entry picks only a day (`DayGrid`),
  its month being the one on screen; a repeating one picks days of the month
  with no month or year. Only the pay date and the end date are full dates.
- Categories and the currency live in `BudgetSettings`, seeded once from
  `DEFAULT_CATEGORIES` (`src/lib/budget/categories.js`). Removing a category
  moves its entries to the type's `other_*`, which cannot be removed. The
  currency is only a symbol: nothing is converted.
- Routes: `GET /api/budget?month=|?year=`, `/api/budget/entries`,
  `/settings`, `/categories`, all on the session JWT. UI in
  `src/components/budget` (`BudgetApp` holds data and the URL: `?view=month|
  graphs|year`, `?month=`, `?year=`). Every chart has a legend and a table
  beside it.

## Dashboard

- Order of the main grid: the timer with three stat tiles under it (focus
  today, focus this week, today's blocks) and the Today calendar running
  down beside both on xl (explicit `xl:row-*`/`col-*`), then Tasks (full
  width), Habits and Cycles. Today's session count sits in the Today card's
  subtitle, not under the timer.
- Tasks and Habits act in place (`src/components/dashboard/DashboardCards.jsx`):
  tick a task, put it on the calendar at a day, time and length (PATCH
  `/api/tasks` with `scheduledDate` + `startMinute` + `durationMinutes`,
  which the calendar already draws), unfold every task and project; click a
  habit's day square to log it (`PUT /api/habits/entries`; several levels
  open a small menu). The page owns the data and saving (`toggleTask`,
  `scheduleTask`, `setHabitLevel` in `src/app/dashboard/page.js`), updating
  first and rolling back on failure. Level colours come from
  `levelShadeClass()` in `src/lib/habitPalettes.js`, shared with the planner.

## Projects and milestones

- A planner project (`Project`: name, description, headerColor, template,
  startDate, endDate) owns `ProjectMilestone` documents (name, description,
  order, status, startDate, endDate) and `Task` documents; a task may point
  at one milestone through `Task.milestone` (subtasks always follow their
  parent). The older `Milestone` model is the timer's session label, not a
  project milestone. A `RoutineTask` is what the UI calls a **cycle**.
- Projects, milestones and tasks all carry an optional `startDate`/`endDate`
  span (the timeline). A task's `scheduledDate` is something else: the day it
  sits on in the week plan. Every route rejects an end before its start; the
  browser helpers are `spanOf()`, `formatDateRange()` and `isInvalidRange()`
  in `src/lib/milestones.js`.
- **Goals, functions and the area page** (the plan is movez-studio Admin →
  Manual → Business structure). A `Goal` may have an `area` (the area's
  objective) or none (personal). A project (`ProjectMilestone`) may name
  the `businessFunction` that owns it (an id from
  `src/lib/business/functions.js`, offered from the area's Studio org) and
  the goal it `servesGoal` (one of the user's own goals; projects serve
  goals, never the reverse). Goal progress is derived from the projects
  serving it (`goalProgress()` in `src/lib/goals.mjs`), never stored; a
  goal no project serves is ticked by hand. A goal may instead carry a
  number to reach (`Goal.measure`: `source` typed | timer | studio, `target`,
  `label` = unit, `value` when typed, `figure` = a Studio figure id, `scope`
  area | all for the timer); its progress is then that number
  (`measureProgress()`, `progressText()`). `GET /api/goals` adds today's
  value as `measured: { value, error? }` (`withMeasured()` in
  `src/lib/integrations/goalMeasures.js`): timer = focus minutes of the
  goal's period from `Session` (sessions labelled with the area's name, or
  all), studio = movez-studio `GET /api/v1/figures` for the area's org
  (`fetchStudioFigures()`, cached five minutes); `?figures=<areaId>` lists
  the numbers for the editor (`MeasureFields` in `GoalLinks.jsx`). Deleting a goal clears
  `servesGoal`; deleting an area makes its goals personal; a Studio merge
  moves them. Task topics fold into functions (`TOPICS[].fn`,
  `functionOfTopic()`). The area page (`ProjectPageView`, in Operations →
  Areas through `AreasApp`) shows the projects split in two (`AreaSplit` in
  `src/components/planner/area`): the list on the left (progress ring, open
  tasks, time left; grouped by function once the area has an org and a
  project has a function; completed ones folded), the picked project on the
  right with its tasks (`ProjectTasks` in `AreaParts.jsx`, quick add by
  Enter). The split follows the width it gets (`@container`); narrower, the
  list comes first and a project opens over it. A task dropped on a project
  in the list, or on a task of another project (`toMilestoneId` in
  `moveTask`), joins that project. "+ Project" and "Edit project…" open
  `ProjectFormModal`, the project form alone; for a new project its header
  has "Suggest projects" (AI, `SuggestDialog`). The
  Studio profile is folded to one line (`pomo.areaStudioOpen`, per
  device). Shared chips and pickers: `src/components/planner/ProjectLinks.jsx`.
- **Icons, not dots**: an area, a project and a task are marked by
  `IconArea` (layers), `IconProject` (folder) and `IconTask` (ticked box)
  from `src/components/areas/AreaIcons.jsx`, in the area's colour
  (`getProjectColorMeta().textClass`, `areaText()`; a project takes its
  area's colour), never a coloured dot. In a pick list give the option
  `icon` with its `colorClass` and `Dropdown` draws it (`textOfSwatch()` in
  `src/lib/projectColors.js`). Functional circles stay: a task's tick, a
  project's done toggle, colour pickers, habit and budget dots.
- Milestone progress is never stored: `milestoneProgress()` in
  `src/lib/milestones.js` derives it from the tasks assigned to the milestone
  (a completed milestone reads 100 %). Statuses live there too.
- Routes: `src/app/api/project-milestones` (CRUD + `/reorder`),
  `src/app/api/projects/structure` (adds reviewed milestones and tasks in one
  request) and `src/app/api/projects/suggest` (AI suggestions, session JWT
  required, returns nothing that is stored). The planner routes use the same
  identity headers as `/api/projects` and `/api/tasks`; the browser helper is
  `apiJson()` in `src/lib/plannerApi.js`.
- Templates are data in `src/lib/projectTemplates.js` (shared with the
  browser); AI prompts and schemas in `src/lib/ai/planning.js` (server only).
  Both only feed the review screen (`StructureReview`): the user selects,
  edits and reorders before `/api/projects/structure` creates anything.
- Planner UI lives in `src/components/planner`: the shared `TaskRow`,
  the project "⋮" modal (`ProjectManageModal`), the creation flow
  (`NewProjectModal`), the suggestion dialog (`SuggestDialog`) and the area
  views (`AreasOverview`; `TimelineView`: one row per area, a lane per
  dated project, marks for dated tasks; an area without dates spans its
  contents; `ProjectPageView`). They are mounted by `AreasApp` in
  Operations, not by the planner.

## Cycles (routine tasks) and the calendar

- A `RoutineTask` is a **cycle** in the UI. It says when it happens through `frequencies` (`daily`, weekday
  keys, `weekly`, `custom`, and the `monthly` flag), `monthly` rules (first
  Monday of the month, first week, the 15th, last day, …), an optional
  `startMinute` (time of day) and an optional `startDate`/`endDate` range.
  `routineOccursOn()` in `src/lib/routineSchedule.js` is the one place that
  decides whether a routine falls on a date; every display (planner grid,
  calendar, dashboard) asks it rather than reading `frequencies` itself, and
  `virtualRoutineTask()` builds the dashed calendar rows it produces.
- Monthly rules are validated with `isValidMonthlyRule()` on the API and
  kept in the same shape client side; `RoutineFrequencyPicker` reports
  `{ frequencies, monthly }` together so the flag and the rules stay in sync.
- Weeks start on Monday or Sunday, per the device preference in
  `src/lib/weekSettings.js` (`useWeekSettings()` in components). Never
  assume Monday: use `getWeekStartOf()`, `dayIndexOf()`, `weekDates()`,
  `weekDayLabels()` and `weeksOfYear()` from `src/utils/timeUtils.js`, and
  derive day names from a plan's real dates. The same module holds
  `showHalfHours` (on by default, Settings > Planner): `WeekCalendar` then
  labels 00:30, 01:30, … and draws a fainter line between the hours. An hour is
  `HOUR_PX` (60) tall. The "No time yet" label folds that row to one slim
  line showing a count per day (`pomo.calendarStripCollapsed`, per device);
  tasks can still be dropped on it.
- Adding a task to the calendar (a dragged range, a day's "no time yet" +)
  or to the planner's week grid opens `AddTaskPopover` from
  `src/components/weekplan/AddTaskDialog.jsx`: a centred dialog with the
  projects down the side and Cycles / Tasks / New tabs. Each cycle shows how
  often it runs (`describeRoutineSchedule()`). It calls `onAdd` with the
  same payloads the calendar always took. A `WeekPlan.weekStart` is the
  first day of that plan's week (whatever the setting was when it was
  created); `days[i].dayOfWeek` is the offset from it. The planner sidebar
  (`WeekPicker`) lists every week of a year and creates a plan on click, so
  there is no "add week" flow to keep in sync.
- Auto-scheduled routines with a `startMinute` render as blocks on the week
  calendar; dropping or ticking one materialises it as a real week task.
  `WeekCalendar` auto-scrolls while a block is dragged, a range is selected
  or a block is resized near its top or bottom edge (`createEdgeScroller`).
- Whether a cycle occurrence still needs its dashed auto row is decided by
  `occurrencesHandled()` in `src/lib/weekPlanView.js`, which the planner
  calendar, the schedule list and the dashboard all ask. A real week task
  answers for the occurrence of the day it came from: moving a cycle task
  records `originDay` (`originDayAfterMove()`, used by the move route and by
  both optimistic updates), and dragging a dashed occurrence to another day
  makes it real there with `originDay` set to the day it left. So the day it
  left does not grow a fresh copy and the day it went to keeps its own
  occurrence. An origin only counts on a day the cycle really runs
  (`occursOnFor()`); otherwise the task answers for the day it sits on.
  Never go back to "is there a task for this routine on this day", which is
  what regenerated them.
- A week task can belong to a project from the add form, and change project,
  duplicate or be deleted from its "⋮" menu (`TaskEditPopover`). The menu
  edits the project of the task itself: a cycle task without one follows its
  cycle, and the empty choice says so ("Same as its cycle"). The picker is
  `ProjectSelect` (the app's `Dropdown`) with `projectOptionsFrom()`. Its
  menu is portaled, so a popover holding it must ignore clicks inside it
  (`isInsideFloatingMenu()`) or it closes before the pick lands. A copy is built by
  `duplicateTaskFields()` so the calendar and the list make the same one (it
  copies the stored block length, never the estimate, which the API may
  refuse as a length). All of it lives in
  `src/components/weekplan/WeekPlanShared.jsx`.
- The same menu sets when the task starts and ends (two time fields; the
  end becomes `durationMinutes`, sent only when it differs from what the
  calendar draws). It has no estimate field any more. A click anywhere else
  closes it; with unsaved edits it asks Save / Discard / Keep editing and
  swallows that click. Its outside-click listener is a capture-phase one on
  purpose: calendar blocks stop mousedown from bubbling, so a bubbling
  listener never hears a click on another block.
- A calendar block resizes from either edge: the top moves its start, the
  bottom its end. The grab zones reach `RESIZE_REACH_PX` past the block (its
  content is clipped, not the block), and its title row is
  `pointer-events-none` with only its buttons taking the pointer, so a press
  near the top edge reaches the zone under the title.
- Notes show in a card beside a task while the pointer rests on it, with a
  Copy button (`useNotesPeek()` + `NotesButton`, one card per view; tapping
  the notes icon pins it, for phones). The calendar passes `allTasks` and a
  `meta` (project, badges), so every block gets the card: project, title,
  time, status and the notes as its description. Do not put notes back
  into `title` tooltips: nothing can be copied from those.
- A calendar block's left line is its project's colour (`TaskColorLines`
  `projectClass`, from the task's own project or its cycle's), followed by
  the cycle's own colours when it has them.
- The calendar also accepts a task dragged in from outside it (the Tasks
  column of the split view). HTML5 drag data cannot be read before the drop,
  so the source leaves its payload in `src/lib/plannerDrag.js` and marks the
  drag with `PLANNER_DRAG_TYPE`; the drop becomes a week task in the same
  project, as the add form's Todo picker does.

## AI news briefing

- Retrieval goes to the movez-studio **news hub** first: one
  `POST /api/v1/news/search` per edition (`src/lib/newsHub/client.js`,
  `NEWS_HUB_URL` + `NEWS_HUB_API_KEY`, a key from movez-studio Admin → News →
  App keys). The hub owns the providers and their budgets (publisher feeds it
  polls, Google News RSS, then capped NewsAPI.ai / Tavily) and brings the
  article text of the strongest items. MCP (`src/lib/mcp`) is the fallback
  when the hub fails or finds too little, and the only path without a hub;
  `NEWS_RETRIEVAL` (`hub,mcp` by default) sets the order. Feature code never
  calls a provider's REST API.
- The **Stories** tab shows the hub's own daily and weekly stories (written
  each morning in movez-studio per language and topic), read per edition
  (language + regions) through `GET /api/news/hub` (`src/lib/news/hubStories.js`),
  kept to `NewsPreference.hubTopics` (keys of the hub's topic list, shared with
  Lexis; empty = all). No AI per reader: a translation is made once per story
  and language (`HubStoryTranslation`, `POST /api/news/hub/translate`), and a
  saved hub story is copied into `SavedStory` (`hub: true`, story = hub id)
  from the hub, never from the browser.
- An edition's `sources` (`{ ids, mode: "prefer"|"only" }`) are hub source
  slugs, chosen in the settings from `GET /api/news/sources` (the hub's
  catalogue, cached). They are copied onto the run's edition when it starts
  and passed to the hub as is. The hub's article keys equal
  `canonicalizeUrl().key` here, so NewsArticle lines up with it: keep
  `src/lib/mcp/normalize.js` and the hub's `src/lib/news/url.ts` identical
  (movez-studio `scripts/news-url-fixture.json` checks both).
- MCP servers (fallback) are named in env vars, tools are discovered at
  runtime, and each capability (web search, news search, page fetch) is
  routed to the server that serves it best.
- Every tool call goes through `invoke()` in `src/lib/mcp/index.js`, which
  paces each server to its requests a minute (`MCP_RPM`,
  `MCP_SERVER_<NAME>_RPM`, default 60; `src/lib/mcp/throttle.js`) and, on a
  "rate limited" answer, pauses every caller of that server and retries
  until the caller's `deadlineAt`. "Rate limited" (wait a minute) and
  "quota_exceeded" (the plan's allowance is used up: nothing retries it, and
  it stops the run like a rejected key) are different codes; keep them apart.
  A search fallback never asks the provider that just refused (`avoidServer`).
- An edition whose searches were still refused for rate limiting is queued
  again once (`attempts`, `notBefore` a minute later) behind the editions
  still waiting, rather than failed; an invocation with only such editions
  left waits for them while it has the time, touching the heartbeat so the
  run is not resumed twice.
- Briefing kinds and their time windows live in `src/lib/news/kinds.js`. Add
  a window or change a reach there, never inline in retrieval or a prompt.
- A run is made of **editions**: the reader keeps one list of them
  (`NewsPreference.editions`), each naming a location or group of locations
  and the briefings it runs in (`kinds: ["daily","weekly","monthly"]`, a
  custom schedule runs the daily ones). `editionsForKind()` picks a run's
  editions; a kind no edition runs in gets a single worldwide one. Each edition plans, searches, summarises and validates on its
  own, in its own language, and is stored as an entry in `Briefing.editions`
  with its stories tagged (`BriefingStory.edition/language/outputLanguage/
  countries`). The run is ready when any edition produced stories.
- A `NewsTopic` carries `editions`: the edition keys it is followed in, empty
  for all of them. `topicsForEdition()` in `generate.js` resolves a run's
  topics per edition, and the implicit worldwide edition ("main") always gets
  every topic, so scoping can never leave a briefing with nothing to search.
  Suggested topics are grouped data in `src/lib/news/topicSuggestions.js`
  (shared with the browser).
- Countries and languages are data in `src/lib/news/locales.js` (shared with
  the browser): the code and English name each provider wants, Brave's
  `search_lang` values, the national outlets that count as reputable in a
  region. Add a country or an outlet there, not in retrieval or a component.
- One edition fills most of a 300 s function, so a run spans several
  invocations: each runs one edition, claims it atomically and asks
  `/api/news/briefings/continue` (Bearer `CRON_SECRET`) to run the next. A
  broken chain is picked up by the cron or by the dashboard, which sees
  `stalled` on the briefing and asks for the next edition itself.
- The AI layer (`src/lib/ai`) only sees retrieved material and returns
  source ids; `src/lib/news/validate.js` maps ids back to stored articles and
  drops anything unsupported. Keep that split: the hub (or MCP) retrieves, OpenAI
  interprets, the app stores and presents.
- News routes verify the session JWT with `requireUser()` from
  `src/lib/news/auth.js` (not the `user-id` header, which is unverified). It
  accepts only tokens carrying the `purpose: "session"` claim that
  `issueSessionToken()` sets, so a token signed with the same secret
  elsewhere is not a session. The browser helper is `newsApi()` in
  `src/lib/news/client.js`.
- Anything the model writes is checked before it is stored: quotes must be
  verbatim in the cited sources, URLs are stripped from prose, and stories
  whose source ids do not resolve are dropped. Add new model-written fields
  to `groundBriefing()` rather than saving them straight through.

## The planner

- Four sections in `TABS` (`src/app/planner/page.js`): goals, calendar
  (`DEFAULT_TAB`: what a bare `/planner` opens), schedule and **routines**,
  which holds habits and cycles behind
  `ROUTINE_VIEWS` (`?view=habits|cycles`). They are still two features in the
  registry, so `tabFeature` picks the one the open view needs.
- A **cycle** is a recurring task. Only the name changed: the model is still
  `RoutineTask`, the route still `/api/routine-tasks`, and the registry key
  still `routines`. Rename labels, not the data. `routineOccursOn()` and the
  rest of `src/lib/routineSchedule.js` keep their names too.
- `LEGACY_TABS` and `LEGACY_VIEWS` map older links (`?tab=habits`, and the
  `?tab=rituals` the section briefly used) onto the current section and view.
  Areas live in Operations: `?tab=tasks` (the old Areas tab) redirects
  there. The planner keeps tasks and milestones only for the calendar's
  Tasks column and the task window.
- The section list (`renderSectionNav()`) is part of every sidebar through
  `withSections()`, on every tab, and the sidebar is what the phone drawer
  shows. There is no horizontal tab strip; do not bring one back for a new
  section, add it to `TABS`.
- The calendar has a split view, Calendar + Tasks, kept in the URL as
  `?tab=calendar&view=split` and switched by the "Tasks" button in its header
  (named "Tasks column" for screen readers, since the Tasks section is a
  button too). The column is `TasksPanel` (`src/components/planner`): pending
  tasks by project, quick add, and each task dragged onto a day or sent to one
  from its menu. It needs lg (1024 px) and up; below that the button and the
  column are simply not drawn. A "Goals" button left of it swaps in the Goals
  column (`GoalsPanel`, `?view=goals`): the week's, month's and year's goals
  for the week on screen, tickable, opening their overview. One column at a
  time.
- Project tasks (Tasks page rows and every Tasks column) get details from
  `TaskDetailsProvider` (`src/components/planner/TaskDetails.jsx`, one per
  screen): resting on a task shows a card with its whole title, project,
  dates and notes (notes can be added there); clicking its title opens the
  task window read only, with Edit. `Task.notes` (max 4000) is patched
  through `/api/tasks`. Tasks column rows wrap to two lines and have a "⋮"
  menu; calendar blocks of an hour or more wrap their title over the lines
  the block holds.
- The notebook (page and floating window) has the same "Tasks" button: it
  opens `NotebookTasks` (TasksPanel over projects and tasks it loads itself,
  no day menu) on the right from md up; open or not is remembered per device
  (`pomo.notebookTasksOpen`).

## The timer

- The countdown is **not** page state. It lives in `TimerProvider`
  (`src/components/timer/TimerProvider.jsx`), mounted once in the root
  layout, so a session survives navigation and reloads. Never put a
  `setInterval` countdown in a page or re-create timer state next to a panel.
- The run itself is data in `src/lib/timerMachine.js` (shared with the
  browser): pure transitions plus `secondsLeft()`, which derives the time
  left from `runningSince`/`remaining`. Time is never counted down in state,
  so every consumer agrees and a reload is exact. Add a transition there, not
  in the provider.
- Two contexts: `useTimerDisplay()` changes twice a second (the panel and
  `TimerBadge` read it) and `useTimerControls()` is stable (pages read it).
  A page that only starts the timer or names the session must take the
  control one, otherwise it re-renders on every tick.
- `TimerControls` is a view over the provider. The dashboard and `/timer`
  both render it and show the same running session; neither owns state.
- The provider saves the finished session to `/api/sessions` itself, using
  the context a page registered with `setSessionContext({ projectId, title,
  tasks })`. Pages react to a save by watching `completedAt`; they must not
  post a session themselves, or one session is written twice.
- With a 0-minute break there is nothing after the focus, so the provider
  saves the session the moment the focus ends and goes back to idle,
  without waiting for "Finish session".
- What the session is about (project + task) is picked in the timer itself
  with `SessionPicker` (`src/components/timer`), which reads and writes the
  run's own context (`useSessionChoice()`), so the dashboard and the navbar
  timer show the same choice. `TimerControls session` loads the lists itself
  (navbar modal); `session={{ projects, tasks, routineTasks }}` reuses a
  screen's lists (dashboard). Do not keep a project/task selection in page
  state next to it.
- `TimerPanel` puts every control in one glass bar under the clock: the
  primary action, focus + break as one control (`DurationPicker`), reset
  and restart as small icons named in a tooltip, and "working on" first in
  the row, taking its free width. The bar is a size container: on a narrow
  one the play button keeps only its icon and the
  task name is left out. Pickers open in `TimerPopover`, which closes on
  Escape without closing the modal underneath.
- Timer notifications carry buttons (`showTimerNotification()` and
  `onTimerNotificationAction()` in `src/utils/notifications.js`): Pause /
  Resume, Start break, Start focus, and Stop (during the focus, saving
  nothing) or End session (after it, saving). On the website they are
  service-worker notifications (`public/sw.js` passes a press to an open
  tab as `{ type: "timer-action" }`); in the desktop app the main process
  shows a Windows toast (`showTimerNotification` in `native/desktop/main.js`)
  whose buttons open `pomodrive://timer?action=…`, delivered without
  bringing the window forward. Each press answers with a notification for
  the new state (`stateNotification()` in `TimerProvider`).
- `TimerBadge` opens the timer modal on every screen, the dashboard
  included, while a session runs or is on break; only an idle badge is
  left out on the dashboard, where the panel is right there.
- The timer is reached from the dashboard, not from the navbar: `NAV_ITEMS`
  in `src/components/Navbar.jsx` deliberately has no Timer entry, and
  `TimerBadge` is the way back to a running session.

## Roles, plans and feature gating

- Roles are `admin` (email in `ADMIN_EMAILS`, default the owner's), `premium`
  (unexpired `User.plan === "premium"`) and `free`. `roleOfUser()` in
  `src/lib/access/server.js` is the only place that decides; nothing stored
  or sent by the client is a role. An admin's `User.viewAs` lowers the
  effective role for previews (`effectiveRole()`), never raises it.
- The feature registry is `FEATURE_CATALOGUE` in `src/lib/access/features.js`
  (shared with the browser) merged with the `AccessConfig` document by
  `normalizeRegistry()`. Add a feature there, with its defaults, and it
  appears in the admin table, the pricing page and the gate. Never hardcode
  a feature list in a page.
- Gate every premium feature twice. Server: `requireUser()` (session routes)
  and `validateIdentityHeaders()` (planner routes) look up the feature behind
  the path (`featureForPath()`) and answer 403 when the plan lacks it; pass
  `feature: "..."` for a route that needs a more specific key. Browser: wrap
  the control in `<Locked feature="...">` or the screen in `<LockedScreen>`
  from `src/components/access/Gate.jsx`; locked controls are drawn greyed
  out with a lock that links to `/pricing`, never hidden and never a dialog.
- The one exception is a feature that is enabled but in **no plan**: it is
  admin only (`isAdminOnly()` in `features.js`). Nobody else is told it
  exists: the verdict is `hidden` rather than `locked`, `NAV_ITEMS` drops it,
  `<Locked>` renders nothing, `<LockedScreen>` renders the app's 404, the
  pricing API leaves it out and the gate answers 404 like the admin routes.
  It follows the effective role, so an admin previewing as Premium or Free
  does not see it either. This is how an unreleased feature ships (Business
  does today); opening it up is ticking a plan under Admin > Subscriptions.
  Until `/api/me` answers, the browser takes the catalogue default, so change
  the catalogue too when a feature is released for good.
- `requireUser()` is async: it verifies the JWT, loads the user (so revoked
  sessions and plan changes apply at once), records usage and gates. Always
  `await` it. Admin routes use `requireAdmin()` from `src/lib/access/admin.js`
  and answer 404, not 403, to anyone else; `/admin` renders `notFound()`.
- Account things (Settings, the admin page, the view-as switcher, pricing)
  belong in `src/components/nav/UserMenu.jsx`, not in `NAV_ITEMS`: the main
  menu is for the app's screens. "Plans and pricing" is in that menu for
  anyone not on Premium, and nowhere else in a signed-in navbar; only a
  signed-out visitor (who has no menu) gets a Pricing button in the bar.
- The browser learns its role from `GET /api/me` through `AccessProvider`
  (`src/lib/access/client.js`, mounted in the root layout); components call
  `useAccess()` / `useFeatureGate()`. The admin bar (`ViewAsBar`) and the
  Connection report (`src/components/admin/ConnectionStatus.jsx`, canonical
  home `/admin?tab=connections`) only render for the real admin, and the
  Connection block in News > Settings is hidden while previewing.
- Usage: `recordRequest()` / `recordExternalCall()` in `src/lib/usage/track.js`
  write `UsageEvent` rows after the response (`next/server` `after()`); the
  OpenAI and MCP wrappers already call them. Attribute background work to a
  user with `withUsageContext()`.

## The logo

- The app draws the logo inline with `<BrandLogo layout="icon|horizontal|stacked">`
  (`src/components/brand`), never an `<img>` of a logo file. Its colours are
  CSS variables per `[data-theme]` from `logoCss()`, which the root layout
  puts in `<head>`: the right theme shows from the first paint, Dark when
  none is set, and nothing waits on `useTheme()` (whose state is "dark"
  until hydration, which would flash the wrong logo).
- One source in `src/lib/brand`: `logoArt.js` is the drawing (from the
  designer's files in `public/logo/pomodrive-new/*.svg`; the tomato is one
  drawing placed in each layout by `fit`), `logo.js` the colours per theme
  (`LOGO_PALETTES`, each role a token of that theme) and the two motions.
  A new theme needs a palette there.
- Motions: `bounce` plays once when a screen opens (the navbar is rendered
  by each page, so its logo bounces on every screen); `windup`, on a loop,
  is waiting. Anything a screen waits on renders `<BrandLoader>` (`screen`
  for a whole page) rather than `null` or a "Loading…" line: the
  `!hasMounted || !user` gates, Suspense fallbacks and `LockedScreen` while
  the plan's verdict loads. Reduced motion stops both.
- The files (each theme's SVG, PNG, animated SVG and WebP under
  `public/logo/pomodrive-new/<theme>/`, the manifest icons in `app/`,
  `src/app/favicon.ico`, `native/desktop/build/icon.png`, and the Android
  launcher icons and splash screens (`native/android/.../res`) and iOS app
  icon and splash (`native/ios/.../Assets.xcassets`)) are built from
  the same module by `npm run build:logos`. Change the module, then run it;
  never edit those files by hand. The old logo files were deleted.
- An installed web app keeps the icon it was installed with. The manifest
  (`public/site.webmanifest`, written by hand) and the apple-touch-icon in the
  root layout carry `?v=` on their icon URLs: bump it with every new icon
  art, so Android's Chrome notices the change and updates the installed app
  (iOS only takes a new icon when the app is added to the home screen again).
  The manifest `id` stays "/": changing it makes it a different app.
- `LaunchSplash` (root layout) is the installed app's launch screen: the
  tomato winding up full screen from the first paint, in standalone display
  mode only (`.pd-launch` in globals.css), fading out once the app started.
  The system splash before it (manifest icon on `background_color`) cannot
  animate.

## Layout

- The root layout's box (`app-bg … min-h-screen flex flex-col`) already
  leaves room for the fixed navbar (top padding) and the phone tab bar
  (bottom padding). A page's root takes `flex-1`, never `min-h-screen`:
  a full screen height inside that padding makes every short page scroll by
  exactly the navbar's height.

- `src/` shared frontend plus API routes (the website)
- `src/proxy.js` CORS so the app shells can call the API
- `scripts/build-web-static.mjs` static export to `dist/web` and `native/desktop/www`
- `capacitor.config.js`, `native/android`, `native/ios` mobile shells
- `native/desktop` Electron shell (its own package.json)
