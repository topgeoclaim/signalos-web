# SignalOS Web

Paste a public URL to check what a signed-out request can read. Get seven results, a score out of 100 and a JSON report you can copy or download. No sign-in, database, keys or inference services are required.

This checks technical readiness only. It does not measure AI rankings or guarantee citations.

## Run locally

Use Node.js 24 and npm. From this directory run

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open [the local checker](http://127.0.0.1:48793/). Enter a public URL including its scheme, for example `https://topgeoclaim.com`. Select **Check page**. Expand **View JSON** for a text copy if clipboard permission is unavailable. Stop the server with Ctrl+C.

## Deploy

[![Deploy to Vercel](./deploy.svg)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Ftopgeoclaim%2Fsignalos-web)

A deployment uses the project root, the static files in `public/` and one Node function in `api/check.js`. No environment variables or integrations are needed. The owner needs a hosting account. Check plan eligibility, outbound network policy, traffic limits and costs before deployment. Visitors need no account.

## Scores

The [public command-line checker](https://github.com/topgeoclaim/signalos-playbook/blob/c5d431ddec2904575afd32c604db854ad9f19c7a/tools/signalos_check.py) defines the scoring. Each passing check earns its full weight.

| Check | Points | Pass condition |
| --- | ---: | --- |
| Signed-out access | 20 | Final response has HTTP status 200 |
| Canonical link | 10 | A canonical link has a nonempty target |
| Crawler access | 20 | None of the five crawler groups has a root block without a root allow |
| llms.txt | 15 | HTTP 200, more than 30 trimmed characters and no HTML opening marker in the first 200 characters |
| Sitemap | 15 | At least one location entry in a readable sitemap |
| JSON-LD types | 10 | At least one string type in parsed JSON-LD |
| Entity links | 10 | At least one string sameAs value in parsed JSON-LD |

A missing robots file counts as allowed, following the CLI. This is a simple rule check, not a complete crawler simulation. The five booleans in `crawler_allowed` follow the order in the CLI's `AI_BOTS` list. For each token the comparison key is the SHA-256 digest of its lowercase UTF-8 spelling. These public rule identifiers require no secret. The checker never impersonates a crawler.

The final URL, title, meta description, word count and 16-character text fingerprint add context without affecting points. The parser reads the response without executing JavaScript. Markup recovery, URL normalization, truncation of long display fields and different versions of a page can produce different details.

## Interface and limits

Send a JSON POST to `/api/check` with a single field such as `{"url":"https://example.org/"}`. Success returns the score and seven checks. A rejected target, timeout or transport failure stops the check without returning a misleading partial score. A normal HTTP error still counts toward the result. The tests use offline fixtures.

- Submit public, non-sensitive URLs only. The service reads the page, then robots.txt, llms.txt and sitemaps for the final origin. It tries up to three declared sitemap addresses and two conventional paths. A redirect or sitemap can lead to another public host. It does not follow metadata links or crawl sitemap entries.
- Only HTTP and HTTPS on standard ports are allowed. No credentials, non-public addresses, ambiguous numeric spellings or HTTPS redirect downgrades. Every hop checks the complete returned address set, then opens a fresh connection to one checked IP with the original host and TLS identity. No cookies or requester headers are forwarded.
- Input is limited to 4 KiB of JSON and 2,048 URL characters. There are at most three redirects per resource, twelve outgoing requests overall and a 14-second network budget. Each response permits 16 KiB of headers and 1,500,000 body bytes. Compressed bodies are refused. Parser complexity limits also apply.
- One process permits four concurrent checks and 30 starts per minute. These are local limits. For public use, add network-level egress protection against private and infrastructure destinations plus a global traffic limit. Use an isolated runtime with no private routes or privileged network access. Hosting networks may treat some public address ranges specially.
- The app does not store checks or send telemetry. Destination servers and the hosting platform may record requests. The report includes URLs and page metadata. Review it before sharing.

## License

MIT. See [LICENSE](./LICENSE). Third-party packages retain their own licenses.
