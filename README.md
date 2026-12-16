# builder-wrapped
GitHub Builder Wrapped web app — generate a Builder Wrapped story, card, and video from public GitHub usernames

## Private GitHub repositories

Public usernames work without signing in. To enable private access, set a random
`AUTH_SECRET` (`openssl rand -hex 32`) in Vercel's project environment variables
or in `.env.local` for local development. Without OAuth credentials, users can
connect with a GitHub personal access token stored in an encrypted browser-session
cookie. Prefer a fine-grained token limited to selected repositories, with
read access to Contents, Metadata, and Pull requests.

For GitHub sign-in:

1. [Register a GitHub OAuth App](https://github.com/settings/applications/new)
   with the production site as its homepage and
   `https://<domain>/api/auth/github/callback` as its authorization callback URL.
2. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in the same Vercel environment
   as `AUTH_SECRET`, then redeploy. Use a separate OAuth app for local development
   with callback `http://localhost:3000/api/auth/github/callback`.

GitHub OAuth Apps require the broad `repo` scope to reach private repositories.
Builder Wrapped only uses the credential for read requests. Disconnecting clears
the site's session; revoke the app or delete a PAT in
[GitHub settings](https://github.com/settings/applications) to invalidate its access.
