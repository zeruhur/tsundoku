# Privacy notice draft, for whoever publishes Tsundoku

Draft privacy notice under articles 13-14 of the GDPR (Regulation (EU) 2016/679), to adapt and complete before publishing the app on a public domain. This is not legal advice: before publishing, have the completed text reviewed by a professional.

Fields in square brackets, `[like this]`, should be replaced with the real details of whoever publishes the app (the "Controller"). The rest of the text describes the app's actual behavior as built: if you customize the code (for example by adding a backend, a user account, or an analytics tool), update this text to match.

---

## Privacy notice

Last updated: [DD Month YYYY]

### 1. Data controller

[Name or company name], [address], reachable for any privacy request at [contact email].

### 2. Nature of the service

Tsundoku is a web app (PWA) that tracks the user's reading. It has no account of its own and no application server: there is no database belonging to the Controller where users' reading data is stored. Data stays in the user's browser, or in the user's own GitHub repository that they connect, or in a file on their own device.

As a result, the Controller named in this notice **does not process, see, or store** any reading data (titles, authors, ratings, notes) of people using the app. This document instead covers the data the Controller processes as the operator of the site that hosts the application.

### 3. Data processed by the Controller

**Technical access logs.** Like any website, publishing the app means the hosting provider automatically collects technical data from ordinary browsing (IP address, browser type, pages requested, date and time of the request). The Controller uses [Netlify / Vercel / other] as hosting provider, which processes this data as a processor under GDPR Art. 28, under the data processing agreement (DPA) that [Netlify/Vercel] makes available to its customers.

**No tracking.** The app does not use tracking cookies, does not use analytics tools, and does not use third-party tracking pixels. No cookie consent banner is shown, because none are used for tracking purposes.

**Data kept only on the user's device, never processed by the Controller:**

- the GitHub access token and repository configuration, if the user connects their own repository;
- the optional Google Books API key;
- a copy of the `tsundoku.txt`, `recipes.txt` and `moods.txt` files and any changes not yet saved;
- book covers already shown, and the list of covers not found;
- if the user uses a local file instead of GitHub: the file itself and the browser's permission to read and write it.

This data is kept only in the user's browser storage (local storage, IndexedDB, Cache API) or in a file chosen by the user on their own device. The "Forget" button in the app's Settings removes it immediately from that browser; data in the user's GitHub repository stays under their exclusive control, through their own GitHub account.

### 4. Purpose and legal basis

Technical access logs are processed to keep the service running, secure, and to prevent abuse, on the basis of the Controller's legitimate interest (Art. 6.1.f GDPR) in keeping the site operational and secure.

### 5. Third-party services the user's browser contacts directly

When the user uses certain features of the app, their browser connects directly to the following services, with their own data: the Controller does not receive, see, or transmit this information, which stays a direct relationship between the user and the third-party service.

- **GitHub** (`api.github.com`): reads and writes the `tsundoku.txt` and `recipes.txt` files, and reads `moods.txt` in the user's repository, with the token the user provides. Privacy statement: <https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement>.
- **Open Library**, run by the Internet Archive (`openlibrary.org`, `covers.openlibrary.org`): book search and covers. Terms: <https://archive.org/about/terms.php>.
- **Google Books** (`www.googleapis.com`): book search and covers, with the user's own API key when set. Terms: <https://developers.google.com/books/terms>.

### 6. Transfers outside the EEA

The hosting provider and the services listed in section 5 may be based, or process data, outside the European Economic Area (typically the United States). These transfers rely on the standard contractual clauses required by European law, included in each provider's own data protection agreement.

### 7. Retention period

Technical access logs are kept for the period set by the hosting provider's own policy [state the period here, if known, or link to the provider's policy]. The Controller keeps no reading data belonging to users, which stays in their browser or in their own GitHub repository.

### 8. Data subject rights

As a data subject, the user has the right of access, rectification, erasure, restriction of processing, portability and objection (Art. 15-21 GDPR), as well as the right to lodge a complaint with a data protection authority (in Italy, the Garante per la protezione dei dati personali: <https://www.garanteprivacy.it>).

For reading data, which always stays only on the user's device or in their own repository, these rights are exercised directly: the "Forget" button in the app's Settings deletes the data from the browser; the user remains the owner of their own GitHub repository and can change or delete it at any time through their own GitHub account.

For requests about the technical access logs processed by the Controller, the user can write to [contact email].

### 9. Children

The service is not specifically directed at children under 16 and does not require any personal data to be used.

### 10. Changes to this notice

The Controller may update this notice; the version published on the site is always the current one.
