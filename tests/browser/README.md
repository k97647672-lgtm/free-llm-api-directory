# Browser quality checks

Run the browser smoke checks from the repository root after installing the isolated tooling:

```sh
npm install --no-save --no-package-lock playwright@1.57.0 lighthouse@12.8.2
npx playwright install chromium
python3 -m http.server 4173 --bind 127.0.0.1
node tests/browser/site-check.mjs
```

The CI workflow also runs Lighthouse against the same local static server and uploads desktop/mobile screenshots plus the Lighthouse JSON report. The first responsive baseline intentionally reports the overflowing elements so any mobile layout regression can be traced before a CSS change is made.
