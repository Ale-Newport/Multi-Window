# Deployment

The build is a folder of static files with relative links. It works at any address and needs no server.

## GitHub Pages

[`ci.yml`](../.github/workflows/ci.yml) type-checks, runs unit tests and browser tests in Chromium, Firefox and WebKit, builds, and publishes every push to `main`.

Once per repository, choose **GitHub Actions** as the source in *Settings → Pages*, or run:

```bash
gh api -X POST repos/Ale-Newport/Multi-Window/pages -f build_type=workflow
```

Then push to `main`, or start the workflow by hand from the *Actions* tab. If it ran before Pages was enabled, the `deploy` job will have failed: re-run it.

If you fork or rename the repository, change the `og:image` address in `index.html`. It is the only absolute link, because link previews require one.

## Anywhere else

```bash
npm run build
```

Upload `dist/`. HTTPS (or `localhost`) is required for Web Locks and the clipboard. Over plain HTTP the fallbacks are used.
