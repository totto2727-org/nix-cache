# nix-cache

Read-only Nix binary cache on Cloudflare Workers and private R2, built with Effect HTTP and Alchemy.

Publishers build, sign, and upload Nix store paths directly to a private Cloudflare R2 bucket through the R2 S3 API. Consumers fetch signed artifacts through an HTTP Basic-authenticated Cloudflare Worker backed by explicit Cache API lookups and R2 reads.

```mermaid
flowchart LR
  Publisher[Trusted publish CI] -->|Signed artifacts via R2 S3 API| R2[Private R2 bucket]
  Client[Nix + netrc] --> Worker[Read-only Worker]
  Worker --> Auth{Basic Auth}
  Auth -->|Valid| Cache[Explicit Cache API]
  Cache -->|Miss| R2
```

## Usage

Add the cache URL, signing public key, and a `0600` netrc file to your Nix configuration:

```ini
extra-substituters = https://cache.example.com
extra-trusted-public-keys = cache.example.com-1:PUBLIC_KEY_BASE64
netrc-file = /absolute/protected/path/nix-cache.netrc
```

```text
machine cache.example.com
login YOUR_USERNAME
password YOUR_PASSWORD
```

Then build or copy store paths as usual:

```bash
nix build .#YOUR_PACKAGE
nix copy --from https://cache.example.com /nix/store/KNOWN_STORE_PATH
```

## Key features

- **Separated read/write boundaries**: Publishers write directly to private R2 via S3 credentials; the Worker is strictly read-only (`GET` and `HEAD` only) with HTTP Basic authentication.
- **Auth-first caching**: Every request is authenticated before any Cache API or R2 lookup, including warm-cache hits.
- **Private client responses**: Every client response carries `Cache-Control: private, no-store` and `Vary: Authorization`.
- **Standard Nix binary cache semantics**: Serves `/nix-cache-info`, `/:name.narinfo`, and `/nar/:segment` with ETag/conditional requests and single byte-range support.
- **Formal policy model**: HTTP authorization, path allowlist, caching, and status-code rules are verified in [specs/http-cache-policy.fsl](specs/http-cache-policy.fsl).

## Prerequisites

- **Consumers**: Nix with substituter support, the cache URL, signing public key, and HTTP Basic reader credentials (Vite+ and Alchemy are not required).
- **Operators / Publishers**: Nix with S3 binary cache support, [Vite+ CLI](https://vite.plus/), and Cloudflare credentials for Alchemy deployment.

## Setup

### Local consumer

Configure `nix.conf` and `netrc` as shown in [Usage](#usage). For multi-user Nix installations, place the `netrc` file where the Nix daemon can read it with restricted permissions and configure trusted substituters rather than disabling signature checks.

### Consumer CI (GitHub Actions)

Configure repository variables (`NIX_CACHE_URL`, `NIX_CACHE_PUBLIC_KEY`) and secrets (`NIX_CACHE_USERNAME`, `NIX_CACHE_PASSWORD`), then use the shared `setup-nix` action:

```yaml
steps:
  - uses: totto2727-org/monorepo/.github/actions/setup-nix@c4f4a308d1a3f73f5d7cfc521184ab8777df3a7d
    with:
      cache-url: ${{ vars.NIX_CACHE_URL }}
      cache-public-key: ${{ vars.NIX_CACHE_PUBLIC_KEY }}
      cache-username: ${{ secrets.NIX_CACHE_USERNAME }}
      cache-password: ${{ secrets.NIX_CACHE_PASSWORD }}
      prepare-dev-shell: 'false'
  - run: nix build .#YOUR_PACKAGE
```

### Operator deployment and publishing

For Alchemy stack deployment, GitHub Actions production deploys, credential separation, Nix signing/uploading to R2, and operational limits, see [docs/operations.md](docs/operations.md).

## API

The Worker exposes a read-only HTTP interface requiring HTTP Basic authentication (`Authorization: Basic ...`). Query strings are rejected with `404`.

| Method        | Path              | Internal Cache TTL | Content-Type               |
| ------------- | ----------------- | ------------------ | -------------------------- |
| `GET`, `HEAD` | `/nix-cache-info` | 60 s               | `text/plain`               |
| `GET`, `HEAD` | `/:name.narinfo`  | 300 s              | `text/plain`               |
| `GET`, `HEAD` | `/nar/:segment`   | 365 d              | `application/octet-stream` |

### Status codes

- `200 OK` / `206 Partial Content`: Full or single byte-range response. Only non-conditional, non-ranged `200 OK` `GET` responses are written to the internal Cache API.
- `304 Not Modified` / `412 Precondition Failed`: Conditional request results (`If-None-Match`, `If-Modified-Since`, `If-Match`, `If-Unmodified-Since`).
- `401 Unauthorized`: Missing or invalid Basic credentials (`WWW-Authenticate: Basic realm="nix-cache", charset="UTF-8"`).
- `404 Not Found`: Disallowed path, non-empty query string, or missing R2 object.
- `405 Method Not Allowed`: Authenticated non-`GET`/`HEAD` request (such as `PUT`), with `Allow: GET, HEAD`.
- `416 Range Not Satisfiable`: Malformed or out-of-bounds `Range` header.
- `502 Bad Gateway`: R2 storage read failure.
- `503 Service Unavailable`: Misconfigured reader credentials, crypto comparison error, or object replacement conflict after retry.

## Development

For contributor rules, architecture, and task commands, see [AGENTS.md](AGENTS.md).

```bash
vp env install
vp install --frozen-lockfile
vp run ci
```

## License

No license file is currently included in this repository.
