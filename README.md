# Browser Extensions

Personal browser extensions, Firefox first. Each folder is a standalone extension with its own `manifest.json`. All extensions require Firefox 140 or newer.

| Extension | What it does |
|---|---|
| [`clipper`](#clipper) | Sends a video page, or any link, to clipvault, or copies the page URL plus the text of a chosen element |
| [`epoch-converter`](#epoch-converter) | Right-click a selected epoch timestamp to see it as an ISO 8601 date |
| [`hide-shorts`](#hide-shorts) | Hides the Shorts entries and Shorts videos on YouTube |
| [`page-veil`](#page-veil) | Hides elements on a site when another element matches a selector and contains (or equals) a search term, or holds a duration longer or shorter than a limit |

## Installing

### Recommended: signed release (regular Firefox, updates itself)

1. Open the [Releases page](https://github.com/shubhs-dev/browser-extensions/releases) and find the latest release for the extension, for example `clipper-v2.0.0`.
2. Drag its `.xpi` file onto a Firefox window, or click it, and confirm the install.

Do this once on each device. After that, Firefox checks [`updates.json`](updates.json) about once a day and installs new versions automatically. To check right away, open `about:addons`, click the gear icon and choose **Check for Updates**.

### For development: temporary add-on

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select the extension's `manifest.json`.

The extension stays loaded until Firefox restarts. After you edit the code, click **Reload** on the same page.

## Releasing a new version

1. Increase `version` in the extension's `manifest.json`. Mozilla never signs the same version twice.
2. Push to `main`.

The [Sign and release extensions](.github/workflows/release.yml) workflow picks up any extension whose version isn't in `updates.json` yet. It signs that version through Mozilla as an unlisted add-on, publishes the `.xpi` as a GitHub Release and adds it to `updates.json`. Installed copies then update themselves.

**One-time setup:** create API credentials at <https://addons.mozilla.org/developers/addon/api/key/>. Add them as repository secrets named `AMO_JWT_ISSUER` (the JWT issuer) and `AMO_JWT_SECRET` under **Settings → Secrets and variables → Actions**. To re-run a failed release, open **Actions → Sign and release extensions → Run workflow**.

## Extensions

### clipper

Sends a video page to [clipvault](https://github.com/shubhs-dev/clipvault), or copies `<page URL> <element text>` to the clipboard, with one click. Its add-on ID is `video-helper@shubhs-dev`, from its first name: Firefox matches updates and settings by it, so it stays.

**Use:** Open a video page and click the Clipper icon (a film-strip C) in the toolbar. What a click does is a setting (`about:addons` → **Clipper** → **Preferences** → **Toolbar click**); the other action is in the icon's right-click menu.

**Shortcut:** **Alt+Shift+V** (**⌥⇧V** on a Mac) does the same as clicking the icon. To change it, open `about:addons`, click the gear icon and choose **Manage Extension Shortcuts**.

**The icon's right-click menu:**

- **Copy URL + title** (or **Send to clipvault**, when that isn't what a click does).
- **Open clipvault** brings up its tab, or opens one.
- **Set up \<site\>…** opens the settings with the current site ready to fill in.
- **Clipper settings…**

**Send a link without opening it:** right-click any link on a page and choose **Send link to clipvault**. The link's text goes along as the title; for a thumbnail, which has none, name the video in clipvault.

- **Send to clipvault** (the default) opens clipvault's Add page with the page's link and title (and any people, title or collection read on their own) filled in, next to the current tab, or in a clipvault tab that's already open. Check the name and click **Add to queue**. The title is the page-title selector's text (below), or the tab's title on a site without one. clipvault's address is a setting too, `http://localhost:8642` unless changed.
- **Copy URL + title** copies `<page URL> <element text>`. The badge shows the result:
  - **✓** (green): the URL and the text were copied.
  - **!** (orange): no selector is set for this site, or nothing matched it, so only the URL was copied.
  - **✗** (red): the clipboard write failed.

**Choose the elements (per site):** Right-click the toolbar icon and choose **Set up \<site\>…**. A settings tab opens with the current site's hostname filled in. Enter the selectors and click **Save**. Each hostname has its own (`www.` is ignored), and each element's text is joined into a single line:

| Selector | Used for |
|---|---|
| **Page title** | Copied after the URL, and sent to clipvault as the page title, which it splits into people, title and collection. The first matching element. |
| **People** (optional) | Sent to clipvault as the people, over what the split gives. Every matching element, one per person, joined with `, `. |
| **Title** (optional) | Sent to clipvault as the video's title, over what the split gives. The first matching element. |
| **Collection** (optional) | Sent to clipvault as the collection, over what the split gives. The first matching element. |

A site needs at least one of them. Without a page-title selector (or a match), clipvault gets the tab's title, and Copy copies only the URL. The optional fields need clipvault 0.5.3 or newer; an older one ignores them.

**Ignore text (optional):** phrases a site adds to its names that your library doesn't have, such as "Watch Free Online", one per line in the site's **Ignore text** box. Clipper takes them out of the page title, people, title, collection, listing links and right-clicked links before it checks with clipvault or sends to it. Upper and lower case don't matter, only whole words count ("HD" leaves "HDR" alone), and a leftover separator or empty bracket goes too: with that phrase, "Alice - Watch Free Online - Lakes" becomes "Alice - Lakes". **Copy URL + title** keeps the page's own text.

**See what clipvault already has (optional):** with a token, the icon shows what clipvault knows about the video on a site with selectors as soon as the page loads, before you click anything:

- **✓** (green): already in the library, or downloaded before and still there. Hover for where.
- **↓** (blue): on its way into clipvault: in its queue, downloading, waiting to be encoded or encoding; or another link to the same video (by name) is.
- **≈** (grey): possibly in the library: a video there has the same title, but other people or another collection. Hover for which. Needs clipvault 0.14.0 or newer.
- **↺** (orange): downloaded before, but no longer in clipvault, and nothing like it is.
- No badge: new to clipvault (hover for the name it would get), or clipvault isn't running.
- **?** (grey): clipvault refused the token. Make a new one.

It checks again when you come back to the tab, so a video you've just queued shows as on its way.

To set it up, open clipvault's **Settings → Browser extension**, click **Make a token** and copy it. Paste it into **clipvault token** in Clipper's preferences and click **Save**. Firefox then asks to let the extension reach clipvault and read your sites with selectors; without that, the icon can only check after a click. The token can only ask clipvault, never change anything, and **Revoke** in clipvault's Settings ends it. Needs clipvault 0.5.6 or newer.

Under the token, the preferences say whether it works: **✓ Connected to \<library\>**, or why not (no token, clipvault not running, the token refused, or Firefox's permission missing). It checks what's saved, again each time you come back to the page.

**Several libraries:** run one at a time at the same address, and the same token works for all of them on that Mac: making a new one in any library replaces it for all. The tooltips name the library that answered, such as "Already in Films", and only the running one is checked. Naming the library needs a clipvault newer than 0.15.0; with an older one it's just "clipvault".

**Mark the videos on listing pages (optional):** on a channel, search or other page that lists videos, Clipper can put a small mark before each video link, with what clipvault knows about it: **✓** (green) in the library, **↓** (blue) on its way in, **↺** (orange) downloaded before but no longer in clipvault, **≈** (grey) possibly in the library under another name; nothing for a video clipvault doesn't know. Hover a mark for details. Set the site's **Listing links** selector to the links that hold each video's title (their text is what clipvault names the video from); it needs the token above, Firefox's permission for the site, and clipvault 0.6.0 or newer. More links are marked as the page loads them, and the marks refresh when you come back to the tab. A new install fills in YouTube's (`a#video-title-link, a#video-title, a.yt-lockup-metadata-view-model__title`); with an older install, paste it into YouTube's row yourself.

YouTube comes preconfigured with `h1.ytd-watch-metadata`, the video title, as its page-title selector. To see, edit or remove all saved sites, open `about:addons` → **Clipper** → **Preferences**. Selectors are saved in the extension's local storage, so they're lost if you remove the extension.

To find a selector on another site, right-click the element, choose **Inspect**, then right-click the highlighted node in DevTools and choose **Copy → CSS Selector**.

If the icon isn't visible, click the puzzle-piece (Extensions) button and pin **Clipper** to the toolbar.

### epoch-converter

Converts a selected Unix epoch timestamp to an ISO 8601 date.

**Use:** Select a timestamp on any page, right-click it and choose **Convert epoch "…" to date**. A panel opens next to the selection showing:

- **UTC:** for example, `2023-11-14T22:13:20.123Z`
- **Local:** the same moment with your UTC offset, for example `2023-11-15T03:43:20.123+05:30`
- **Relative:** for example, "3 years ago"

Each date has a **Copy** button. To close the panel, press **Esc** or click outside it.

**Units** are worked out from the number of digits:

| Digits | Read as |
|---|---|
| up to 11 | seconds |
| 12–14 | milliseconds |
| 15–17 | microseconds |
| 18–19 | nanoseconds |

Precision finer than a second is kept in the output, and decimal seconds such as `1700000000.5` also work. Spaces, commas and underscores in the selection are ignored, and negative values convert to dates before 1970.

Some pages don't let extensions add anything to them, such as Firefox's PDF viewer, `about:` pages and addons.mozilla.org. There, the result appears as a system notification instead, and the UTC date is copied to the clipboard automatically.

### hide-shorts

Hides YouTube Shorts: the Shorts entry in the side menu and the mini side menu, and Shorts videos in video grids. It re-checks the page whenever YouTube changes it, so Shorts stay hidden as you browse. There's nothing to set up.

### page-veil

Hides parts of a page on the sites you choose, based on rules you set per site. It keeps hiding as the page loads more content, for example on infinite scroll.

**Add a rule:** On the site, click the Page Veil toolbar button and fill in:

- **Find elements matching:** a CSS selector, for example `.post .author`.
- **whose text contains / equals:** the search term. Matching ignores case and extra whitespace. Leave it blank to match any text.
- **whose text is longer than / is shorter than** (under *as a duration*): a time limit instead of a search term, for example `10:00`, `35 min 2 s` or `1h 30m`; a bare number means minutes. Page Veil reads the first duration in the element's text, written as `7:00` or `1:02:03`, or with units such as `35min 2 seconds`, `1h 5m` or `7 minutes, 2 seconds`. The comparison is strict: a 10:00 video is neither longer nor shorter than `10:00`. An element with no duration in its text (for example a "LIVE" badge) is never hidden by these rules, so point the first selector at the duration itself, for example a video's length badge.
- **then hide:** what to hide when an element matches:
  - **the closest ancestor matching** a selector, for example `.post` hides the whole post around a matching author.
  - **every element on the page matching** a selector, for example a banner elsewhere on the page.
  - Leave the selector blank to hide the matched element itself.

On a site that already has rules, the form starts with the selectors of the most recent one, so usually you only type the new search term. The first rule for a site asks for permission to access that site. Page Veil runs only on sites you have allowed. Rules apply immediately in open tabs.

**On/off switch:** The switch at the top of the popup turns Page Veil off on the current site and shows everything it was hiding. Turning it back on re-applies the rules to the page, which also helps if something stopped being hidden. Under the site name, the popup shows how many elements it is hiding on the page.

**Manage rules:** **Rules on this site** at the bottom of the popup expands to list them. Each has a checkbox to turn it on or off, plus **Edit** and **Delete**. **All sites…** (or `about:addons` → **Page Veil** → **Preferences**) lists the rules for every site. Rules are stored per hostname (`www.example.com` and `example.com` are separate sites) in the extension's local storage, so they're lost if you remove the extension.

**Performance:** Page Veil does nothing on sites without rules. On a site with rules, it re-checks the page at most once every 150 ms while the page is changing, and not at all while the tab is in the background.

## Development

```bash
pnpm dlx web-ext lint --source-dir <extension>   # validate
pnpm dlx web-ext run  --source-dir <extension>   # launch a throwaway Firefox profile with the extension loaded
```
