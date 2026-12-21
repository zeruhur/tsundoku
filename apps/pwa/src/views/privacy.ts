import { h } from '../dom';

/**
 * Every host the app connects to directly from the browser, with its own
 * data, never through a server of this app's own. Kept as data, not prose,
 * so a test can check it against the CSP's `connect-src` (SPEC 7.4): a host
 * added to one and not the other is a disclosure this page would get wrong.
 */
export const THIRD_PARTIES: { name: string; hosts: string[]; note: string; policyUrl: string; policyLabel: string }[] = [
  {
    name: 'GitHub',
    hosts: ['api.github.com'],
    note: 'reads and writes tsundoku.txt and recipes.txt, and reads moods.txt in your own repository, with the token you provide.',
    policyUrl: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
    policyLabel: "GitHub's privacy statement",
  },
  {
    name: 'Open Library',
    hosts: ['openlibrary.org', 'covers.openlibrary.org', 'archive.org', '*.archive.org'],
    note: "looks up books and their covers. Run by the Internet Archive: many covers come from the Archive's own servers (archive.org).",
    policyUrl: 'https://archive.org/about/terms.php',
    policyLabel: 'Internet Archive terms and privacy',
  },
  {
    name: 'Google Books',
    hosts: ['www.googleapis.com'],
    note: 'looks up books and their covers, with your own key if you set one.',
    policyUrl: 'https://developers.google.com/books/terms',
    policyLabel: 'Google Books API terms',
  },
];

const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

/**
 * Static, no account and no server of its own: this page says exactly what
 * is kept, and where, for anyone hosting this app publicly (GDPR Art. 13-14).
 * Reachable with no data loaded, unlike every other screen.
 */
export function privacyView(): HTMLElement {
  return h(
    'div',
    { class: 'view' },
    h('h1', null, 'Privacy'),
    h(
      'p',
      null,
      'Tsundoku has no account and no server of its own: there is nothing here for your reading data to be sent to. This page says exactly what is kept, and where.',
    ),
    h('h2', null, 'What stays only on this device'),
    h(
      'ul',
      null,
      h('li', null, 'Your GitHub token, repository settings, and Google Books API key, if you set one.'),
      h('li', null, 'The last recipe and season duration for each library. Pins and dismissals last only for the open session.'),
      h('li', null, 'The latest app version opened in this browser, the theme, separate display choices for Pile and Library, and the order of the lists in Journeys.'),
      h('li', null, 'A copy of tsundoku.txt, recipes.txt and moods.txt, and any change not sent yet.'),
      h('li', null, 'Book covers already shown, and a note of the ones that were not found.'),
      h('li',null,'On this device stores your original reading log and optional file copies in IndexedDB. Clearing site data removes them. Download backups before clearing storage.'),
      h('li', null, 'If you use a local file instead of GitHub: the file itself, and the browser’s permission to read and write it.'),
    ),
    h(
      'p',
      null,
      'All of this lives in this browser’s own storage (local storage, IndexedDB, the Cache API, or a file you picked yourself): never on a server run by whoever hosts this page. "Forget" in Settings erases it from this browser; a file on your own device, or your own GitHub repository, stays under your own control.',
    ),
    h('h2', null, 'Where your browser connects directly'),
    h(
      'p',
      null,
      'For the features below, your browser talks to these services directly, with your own data: this page’s host never sees it or relays it.',
    ),
    h(
      'ul',
      null,
      THIRD_PARTIES.map((tp) =>
        h('li', null, h('strong', null, tp.name), ` (${tp.hosts.join(', ')}): ${tp.note} `, link(tp.policyUrl, tp.policyLabel), '.'),
      ),
    ),
    h('h2', null, 'What the host of this page can see'),
    h(
      'p',
      null,
      'Serving this page leaves the ordinary trace any web request does: your IP address and the files you asked for, in the hosting provider’s own server logs. No cookie banner is shown here, because this app sets no tracking cookies, and the browser storage above is strictly necessary for the features you asked for, not for tracking.',
    ),
    h('h2', null, 'About'),
    h(
      'p',
      null,
      'Tsundoku is independent, open source software (MIT license) and is not affiliated with or endorsed by GitHub, Google, or the Internet Archive.',
    ),
  );
}
