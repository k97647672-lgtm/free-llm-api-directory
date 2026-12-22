# Free LLM API Directory

A static, responsive directory built with HTML, CSS and vanilla JavaScript.

## Run locally
Because the site fetches `providers.json`, serve this folder over HTTP:

```bash
cd free-llm-api-directory
python3 -m http.server 8000
```

Open http://localhost:8000

## Update provider data
Edit `providers.json`. Each provider has:
- `id`, `name`, `status`, `freeLabel`
- `signup`, `card`, `phone`
- `baseUrl`, `keyUrl`, `docsUrl`
- `models[]` with `id`, `name`, `context`, `limits`, `modalities`, `baseUrl`, `model`, `apiStyle`, `free`
- `sources[]` for audit links

Update `lastRefreshed` (YYYY-MM-DD) whenever data is reviewed. Keep uncertain verification requirements explicit rather than guessing.

## Security
The playground sends requests directly from the user's browser to the selected provider. Keys are not stored in localStorage, cookies, or sent to this site's server. The provider receives the key and prompt. Browser CORS policies may block requests; use the provider's official SDK or a local backend proxy for a reliable developer workflow. Never expose a production API key in a public frontend.

## Config generator caveat
Generated snippets are starting templates. Tool configuration formats change, and provider protocol compatibility differs. In particular, Claude Code expects Anthropic Messages API semantics; a generic OpenAI-compatible base URL is not a drop-in replacement.

## Data quality
This is a starter dataset, not a live quota monitor. Some context lengths and signup requirements are marked as variable or uncertain. Verify provider docs and account console before use. Trial credits are not classified as permanently free.
