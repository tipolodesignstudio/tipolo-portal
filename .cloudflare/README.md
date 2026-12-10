# Hosting on Cloudflare Pages

portal.tipolo.ca is served by Cloudflare Pages from this repository's `main`
branch. Every push to `main` deploys.

Project settings (Workers & Pages -> this project -> Settings):

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Build command | `sh .cloudflare/build.sh` |
| Build output directory | `_site` |
| Environment variable | `NODE_VERSION` = `24` |

The site is the same as the GitHub Pages workflow builds: the React app at `/`,
the previous portal at `/legacy/`, and `/beta/` redirecting to `/`.

Supabase sign-in links (sign-up confirmation, password reset) return to
whatever address the portal is opened at, so they keep working on
portal.tipolo.ca with no Supabase change. On a `*.pages.dev` preview address,
password sign-in works but emailed links and Google sign-in will not unless
that address is added in Supabase (Authentication -> URL Configuration) and
in the Google Cloud OAuth client.

Once Cloudflare serves portal.tipolo.ca, `.github/workflows/pages.yml` and
`CNAME` can be deleted and GitHub Pages turned off.
