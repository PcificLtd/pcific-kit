# All Six PCIFIC Tools Example

Runnable Node.js 22+ ES module example showing how a shop backend wires every PCIFIC tool cleanly with `@pcific/sdk`:

1. **Explicit `PCIFIC_MODE` key selection**: defaults to `test` outside production and prints a warning if `PCIFIC_LIVE_KEY` is explicitly enabled outside production.
2. **Orbit (SSE)**: streams `POST /api/v1/listings` progress and receives the generated listing in your shop's fields.
3. **Safeguard (SSE)**: streams `POST /api/v1/safeguard/reviews` scoring, fixes, and buyer FAQ.
4. **Ask PCIFIC (SSE)**: streams `POST /api/v1/ask-pcific` answer blocks with checked sources.
5. **PixelTrace**: checks raw image bytes with `POST /api/v1/pixel-trace/check` for reused or edited photos.
6. **Message Check**: sends the canonical `text` field and verifies the signed receipt offline with `PCIFIC_SIGNING_SECRET` before saving the message.
7. **Dispute Pack**: records a sale with canonical minor-unit `price: { amount, currency }` (for example `845000` pence for GBP 8,450.00) and stores chat messages using canonical `text`.

## Run it

```bash
npm install @pcific/sdk
PCIFIC_TEST_KEY=pcific_test_your_key_here node index.mjs
```

Optional environment variables:

- `PCIFIC_MARKETPLACE_ID`: required when your account manages more than one shop.
- `PCIFIC_SIGNING_SECRET`: enables offline Message Check receipt verification in step 5.
- `SAMPLE_PHOTO_PATH`: path to a local JPEG file to run the PixelTrace duplicate check in step 4.
- `PCIFIC_MODE`: `"test"` (default outside production) or `"live"` (production only, paired with `PCIFIC_LIVE_KEY`).
