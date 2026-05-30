# Birdtasia

A one-page listening experience with liner notes and browser audio playback.

## Local preview

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Deploy (GitHub Pages)

This site is a static site served from the repository root on GitHub Pages.

Live site: [birdtasia.com](https://birdtasia.com)

### Custom domain DNS

Point `birdtasia.com` at GitHub Pages:

**Apex (`birdtasia.com`)** — four `A` records:

| Type | Name | Value |
|------|------|-------|
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |

**Optional `www`** — one `CNAME` record:

| Type | Name | Value |
|------|------|-------|
| CNAME | `www` | `spenhar.github.io` |

The `CNAME` file in this repo tells GitHub Pages to serve the site at `birdtasia.com`. After DNS propagates, enable **Enforce HTTPS** under the repository’s GitHub Pages settings.
