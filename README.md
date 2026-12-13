# SignalOS Web

## Why SignalOS Web?

**Your browser shows the product. Does the raw HTML contain its structured data?** Run a signed-out check before and after a release. If `Product` disappears from the JSON-LD types, compare the server response with the rendered page.

<p align="center">
  <a href="#run-locally"><strong>Run&nbsp;locally</strong></a> &nbsp;·&nbsp;
  <a href="#scores">Seven&nbsp;checks</a> &nbsp;·&nbsp;
  <a href="#interface-and-limits">API&nbsp;&amp;&nbsp;limits</a> &nbsp;·&nbsp;
  <a href="#deploy">Deploy</a> &nbsp;·&nbsp;
  <a href="https://github.com/topgeoclaim/signalos-playbook">Playbook&nbsp;↗</a>
</p>

## Part of SignalOS

**Service as a Software · Sell Work, Not Software**
Compare two JSON reports to catch markup lost in a release. Your team or TopGEOClaim Managed Delivery can then check the fix on the public page while signed out.

Self-host the MIT checker for **seven pass/fail results** and a JSON report. The [SignalOS Playbook](https://github.com/topgeoclaim/signalos-playbook) shows your team how to review the fix, lock the approved files with SHA-256 and check the live page signed out.

![Typical scope of monitoring, unchecked posting and SignalOS. MIT tools check raw HTML and expose the weights. A team produces visuals, reviews changes and verifies the public result.](./docs/signalos-vs-alternatives.svg)

*Typical category scope; products vary. A cross means the step is not part of that category's default scope, not that a product fails.*

One local Web audit of the TopGEOClaim homepage took **under 5 seconds** on 13 Dec 2026, excluding setup and browser time. Other pages can take longer. The zero-dependency Python CLI lives in the Playbook. Web uses a parser package.

Enter a public URL to inspect its HTML, crawler rules and site files. Copy or download the score and report.

The score measures technical readiness for AI search. It does not predict rankings or guarantee citations.

![SignalOS Web by TopGEOClaim. Six of seven checks pass in this example, for a score of 85 out of 100.](./docs/signalos-web.svg)

> **Why 85/100?** In this [test case](https://github.com/topgeoclaim/signalos-web/blob/ccb9f93cb7310d7516a0e916fdd26b21860f7a10/test/scoring.test.js#L27-L33), six checks pass. The `llms.txt` file has 30 characters after trimming, one short of the 31 needed to earn the last 15 points.

![Run the audit, apply the three-layer method, render visuals, review the exact files and publish across channels. Check the result signed out and send any discrepancy back for another audit.](./docs/signalos-stack-flow.svg)

The **3-Layer Signal Stack** covers access, sourced answers and signed-out proof. The Playbook describes TopGEOClaim’s 13-seat setup. Your team handles visuals, independent review, human approval for sensitive actions and publishing. [Compare all eight capabilities](https://github.com/topgeoclaim) · [Watch the 18.4-second replay](https://www.linkedin.com/feed/update/urn:li:activity:7537786431411470337/)

*Duration from the approved W2 video pack.*

## Run locally

You’ll need **Node.js 24** and **npm**. The checker runs without API keys, a database or an AI service.

```sh
git clone https://github.com/topgeoclaim/signalos-web.git
cd signalos-web
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

1. Open [the local checker](http://127.0.0.1:48793/) and enter a public URL with `https://` or `http://`, such as `https://topgeoclaim.com`.
2. Select **Check page**. Each result shows the points earned and what the checker found.
3. Choose **Copy JSON** or **Download JSON**. If clipboard access is blocked, expand **View JSON** to copy the report manually.

Press `Ctrl+C` to stop the server. The tests use offline fixtures.

## Scores

Each check earns all its points or zero. The weights follow the [SignalOS command-line checker](https://github.com/topgeoclaim/signalos-playbook/blob/c5d431ddec2904575afd32c604db854ad9f19c7a/tools/signalos_check.py).

| Check | Points | What passes |
| --- | ---: | --- |
| Signed-out access | 20 | The final page returns HTTP 200. |
| Canonical link | 10 | A canonical link has a nonempty `href`. |
| Crawler access | 20 | All five crawler groups can access the root under the checker’s `robots.txt` rules. |
| `llms.txt` | 15 | HTTP 200, more than 30 characters after trimming, and no `<html` in the first 200 characters. |
| Sitemap | 15 | A readable sitemap contains at least one `<loc>` tag. |
| JSON-LD types | 10 | Parsed JSON-LD contains a string value for `@type`. |
| Entity links | 10 | Parsed JSON-LD contains a string value for `sameAs`. |

The final URL, title, meta description, word count and 16-character text fingerprint are for reference. They do not affect the score.

<details>
<summary><strong>How SignalOS interprets crawler rules and HTML</strong></summary>

The checker reads root rules in `robots.txt`. A root-level `Allow` overrides a root-level `Disallow`. If the file is missing or unreadable, the checker treats access as allowed. It never impersonates a crawler or simulates a full crawl.

The five values in `crawler_allowed` follow the order of the CLI’s `AI_BOTS` list. To match a token, the checker takes the SHA-256 digest of its lowercase UTF-8 spelling. These identifiers are public and require no secret.

The [HTML parser](./lib/audit.js) reads the server response without running JavaScript. Markup recovery, URL normalization, shortened display fields and page changes can affect the details you see.

</details>

## Interface and limits

With the local server running, send a JSON `POST` to `/api/check`. The request accepts one field, `url`.

```sh
curl -sS http://127.0.0.1:48793/api/check \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.org/"}'
```

A completed check returns `score`, `max_score`, seven entries in `checks` and the page metadata. An HTTP error from the target page still counts toward the result. A rejected URL, timeout or network failure stops the check without a partial score.

**Use public, non-sensitive URLs only.** The app stores no checks and sends no telemetry. Destination servers and hosting providers may log requests. Review URLs and metadata before sharing a report.

<details>
<summary><strong>Request limits and network behavior</strong></summary>

| Resource | Limit |
| --- | --- |
| Input | 4 KiB of JSON and 2,048 URL characters |
| Network | 3 redirects per resource, 12 requests overall and a 14-second network budget |
| Response | 16 KiB of headers and 1,500,000 body bytes per response. Compressed bodies are refused. Parser complexity limits also apply. |
| Per process | 4 concurrent checks and 30 starts per minute |

The checker fetches the page, then reads `robots.txt`, `llms.txt` and sitemaps for the final origin. It tries up to three declared sitemap addresses and two conventional paths. Redirects and sitemaps may lead to another public host. It does not follow metadata links or crawl sitemap entries.

Only HTTP and HTTPS on standard ports are allowed. The [network client](./lib/network.js) rejects credentials, non-public addresses, ambiguous numeric spellings and HTTPS downgrades. At each hop it checks every returned address, then opens a fresh connection to one checked IP while preserving the original host and TLS identity. It forwards no cookies or requester headers.

</details>

## Deploy

[![Deploy to Vercel](./deploy.svg)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Ftopgeoclaim%2Fsignalos-web)

Deploy from the repository root. Vercel serves [`public/`](./public/) and runs one Node.js function, [`api/check.js`](./api/check.js). No environment variables or integrations are required. The owner needs a hosting account. Visitors can use the checker without an account.

> [!IMPORTANT]
> **Before public deployment**, isolate the runtime from private routes and privileged networks. Block outbound access to private and infrastructure destinations at the network level. Add a global traffic limit because the built-in limits apply per process. Check hosting plan eligibility, outbound network policies, traffic limits and costs. Some hosts route public address ranges differently.

**Prefer hosted / managed?** [TopGEOClaim’s hosted app](https://app.topgeoclaim.com) offers a free website check. Sign-in is required. The app is closed source and separate from both MIT projects. TopGEOClaim also offers Managed Delivery.

## License

[MIT](./LICENSE) · SignalOS Contributors / [TopGEOClaim](https://topgeoclaim.com/). Third-party packages retain their own licenses.
