# The store's and the website's APIs

The terminal commands for the extension's numbers and for sending a release to the Chrome Web Store. Secrets stay in
1Password or behind gcloud; nothing here writes one to disk. Which numbers fill the weekly log: [launch.md](launch.md)'s
*Reading the numbers*; when to upload: [CONTRIBUTING.md](../CONTRIBUTING.md)'s *Releasing*.

## The Chrome Web Store API

The maintainer's gcloud sign-in impersonates the service account `cws-publisher` (project `hrem-chrome-web-store`,
added on the dashboard's *Account* page), so there is no key. Name the publisher in the path (`publishers/-` is
refused), and keep URLs in braces: zsh reads `$I:q…` as a modifier and the call answers 404.

```sh
# .readonly for reading; drop it to upload and submit.
T=$(gcloud auth print-access-token --scopes=https://www.googleapis.com/auth/chromewebstore.readonly \
  --impersonate-service-account=cws-publisher@hrem-chrome-web-store.iam.gserviceaccount.com)
N=publishers/e24b428f-1d4b-49ad-99fc-9c4b6e03eda8/items/lmjcbhajlnbpldofejcglcdclceampjp
I=https://chromewebstore.googleapis.com/v2/$N
curl -s -H "Authorization: Bearer $T" "${I}:fetchStatus"
```

`publishedItemRevisionStatus` is what the store serves (`crxVersion`, `deployPercentage`);
`submittedItemRevisionStatus` is a version in review.

### Uploading and submitting a release

Upload the release's own ZIP and check for `"uploadState": "SUCCEEDED"` and the new `crxVersion`. It stays a draft
until submitted. The listing, privacy practices and permission justifications can't be changed by the API: change
them on the dashboard first.

```sh
gh release download v<version> -p '*.zip' -D /tmp/rel
curl -s -X POST -H "Authorization: Bearer $T" -T /tmp/rel/health-records-export-for-maccabi-<version>.zip \
  "https://chromewebstore.googleapis.com/upload/v2/${N}:upload"
curl -s -X POST -H "Authorization: Bearer $T" "${I}:publish"     # submit for review
```

### Installs, users, listing views and reviews

```sh
R='timeSpec.firstDate.year=2026&timeSpec.firstDate.month=10&timeSpec.firstDate.day=14&timeSpec.lastDate.year=2026&timeSpec.lastDate.month=<m>&timeSpec.lastDate.day=<Saturday>&pageSize=1000'
m() { curl -s -H "Authorization: Bearer $T" "${I}:queryMetrics?${R}&$1" \
  | jq -r '.metricRows[]? | "\(.date.month)-\(.date.day) \(.dimensionValues | join(",")) \([.metricValues[] | "\(.metric)=\(.value)"] | join(" "))"'; }
m 'metrics=page-views&dimensions=utm-source'          # listing views by source
m 'metrics=page-views'                                 # all listing views
m 'metrics=installs&metrics=uninstalls&dimensions=install-type'
m 'metrics=installs&dimensions=country'
m 'metrics=users-7d'                                   # the dashboard's Weekly users; read the Saturday
curl -s -H "Authorization: Bearer $T" "${I}/ratingSummary"; curl -s -H "Authorization: Bearer $T" "${I}:fetchReviews"
```

Rows are days, not totals, and empty days are left out: add them up from 14 October. One dimension per call (also
`country`, `language`, `os`, `install-source`, `utm-medium`, `utm-campaign`). Untagged listing views are all views less
`site` and `github`. `from_webstore` installs are someone pressing *Add to Chrome*; `other` installs include about 24 a
day from Romania since 30 October, which never show among the users, so the log keeps the two apart. The dashboard
shows the last 30 days if the API is down.

## GoatCounter: the website's visits

The token is the "GoatCounter API" item in 1Password (`GOATCOUNTER_API_KEY` in `.env.tpl`). Dates must be full
timestamps:

```sh
op run --env-file=.env.tpl -- sh -c 'curl -s -H "Authorization: Bearer $GOATCOUNTER_API_KEY" \
  "https://maccabi-export.goatcounter.com/api/v0/stats/total?start=2026-10-14T00:00:00Z&end=<Saturday>T23:59:59Z"' \
  | jq -r '"total \(.total)", (.stats[] | "\(.day) \(.daily)")'
```

For hours, open `https://maccabi-export.goatcounter.com/?period-start=2026-10-14&period-end=<Saturday>&daily=true` and
read the chart in the console:

```js
JSON.parse(document.querySelector('.widget-loaded[data-stats]').dataset.stats)
  .map(d => `${d.day} ${d.daily} ${d.hourly.map((v, h) => v ? `${h}h×${v}` : '').filter(Boolean)}`)
```

Hours are UTC. Referrers are all "(unknown)", since the counter image sends none ([launch.md](launch.md)'s *Measuring*).

## GitHub: the repo's traffic

Traffic needs write access and keeps 14 days:

```sh
R=RoniRachmani/health-records-export-for-maccabi
gh api repos/$R --jq .stargazers_count
gh api repos/$R/stargazers -H "Accept: application/vnd.github.star+json" --jq '.[].starred_at'
gh api repos/$R/traffic/views --jq '.views[] | "\(.timestamp[:10]) \(.count) views, \(.uniques) people"'
gh api repos/$R/traffic/popular/referrers --jq '.[] | "\(.referrer) \(.count)/\(.uniques)"'
```

## Google Analytics: the store's listing

Property `558851850`, turned on from the store dashboard on 23 November. It sees only Google's listing page, so the
Privacy Policy is unchanged, and the log doesn't need it: the store API already splits views by source.

The store owns the Analytics account and the maintainer isn't an Administrator, so no service account can be added.
The terminal signs in as the maintainer through the "gcloud analytics" OAuth client (its file in `~/.config/gcloud/`,
never in the repo). The sign-in lapses weekly; sign in again on a 401:

```sh
gcloud auth application-default login --client-id-file="$HOME/.config/gcloud/hrem-analytics-client.json" \
  --scopes=https://www.googleapis.com/auth/analytics.readonly,https://www.googleapis.com/auth/cloud-platform
G=$(gcloud auth application-default print-access-token)
curl -s -X POST -H "Authorization: Bearer $G" -H "Content-Type: application/json" \
  -H "x-goog-user-project: hrem-chrome-web-store" \
  "https://analyticsdata.googleapis.com/v1beta/properties/558851850:runReport" \
  -d '{"dateRanges":[{"startDate":"7daysAgo","endDate":"today"}],"dimensions":[{"name":"country"}],
       "metrics":[{"name":"activeUsers"},{"name":"screenPageViews"}]}' \
  | jq -r '.rows[]? | "\(.dimensionValues[0].value) \(.metricValues | map(.value) | join(" "))"'
```

Other dimensions: `date`, `sessionSource`, `pageTitle`; metrics: `sessions`, `eventCount`.

## ElevenLabs: store video narration

The key is the "ElevenLabs API" item in 1Password (`ELEVENLABS_API_KEY` in `.env.tpl`, `op://Private/nxf7kdnp6vh5g2ixgmj3wamseu/credential`), used by `store-video` for narration, word-timed captions and `--eleven` sound. Read-only account check:

```sh
op run --env-file=.env.tpl -- sh -c 'curl -s -H "xi-api-key: $ELEVENLABS_API_KEY" https://api.elevenlabs.io/v1/user'
```

## Google Developer Knowledge API

API key `developer-knowledge-claude` in GCP project `full-stack-react-493e2` (restricted to `developerknowledge.googleapis.com`), stored in 1Password as "Google Developer Knowledge API key" (`op://Private/zt4ln75wipcffpynpduvbmmz2u/credential`). Read-only check:

```sh
DEV_KNOWLEDGE_KEY='op://Private/zt4ln75wipcffpynpduvbmmz2u/credential' \
  op run -- sh -c 'curl -s -H "x-goog-api-key: $DEV_KNOWLEDGE_KEY" \
    "https://developerknowledge.googleapis.com/v1alpha/documents:searchDocumentChunks?query=chrome+extensions&pageSize=1"'
```
