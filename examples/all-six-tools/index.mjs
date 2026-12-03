/**
 * End-to-end server example wiring all six PCIFIC tools with `@pcific/sdk`.
 *
 * Run locally with a test key:
 *   PCIFIC_TEST_KEY=pcific_test_your_key_here node index.mjs
 *
 * `@pcific/sdk` reads `PCIFIC_MODE` automatically (defaulting to "test"
 * outside production and warning if "live" is active locally), so you can
 * safely keep both `PCIFIC_TEST_KEY` and `PCIFIC_LIVE_KEY` in `.env`.
 */

import { readFile } from "node:fs/promises";
import { createPcificClient } from "@pcific/sdk";

const pcific = createPcificClient({
  baseUrl: process.env.PCIFIC_BASE_URL ?? "https://business.pcific.ai",
  marketplaceId: process.env.PCIFIC_MARKETPLACE_ID,
  signingSecret: process.env.PCIFIC_SIGNING_SECRET,
});

console.log(`Connected to PCIFIC in ${pcific.mode} mode.`);

// 1. Orbit: stream listing generation over Server-Sent Events (SSE).
async function runOrbit() {
  const stream = pcific.orbit.streamListing({
    notes: "Rolex Explorer II 226570, white Polar dial, 2021, box and papers, light desk wear on clasp.",
    price: true,
    safeguard: true,
    faq: true,
  });

  for await (const frame of stream) {
    console.log("[orbit]", frame.event, frame.data?.status ?? "");

    if (frame.event === "done") return frame.data;
  }

  return null;
}

// 2. Safeguard: stream a listing quality review over SSE.
async function runSafeguard(listing) {
  const stream = pcific.safeguard.streamReview({
    listing: listing ?? {
      title: "Rolex Explorer II 226570, white dial, 2021",
      description: "Full set with box and papers. Light wear on clasp. Never serviced.",
      price: { amount: 845000, currency: "GBP" },
    },
    review: true,
    faq: true,
  });

  for await (const frame of stream) {
    console.log("[safeguard]", frame.event, frame.data?.score ?? frame.data?.status ?? "");

    if (frame.event === "done") return frame.data;
  }

  return null;
}

// 3. Ask PCIFIC: stream a sourced buyer answer paragraph by paragraph.
async function runAskPcific() {
  const stream = pcific.askPcific.askStream({
    question: "Can I return this watch if it does not fit?",
    quotes: true,
    item: { id: "listing_226570" },
  });

  for await (const frame of stream) {
    if (frame.event === "block") {
      console.log("[ask-pcific block]", frame.data);
    }

    if (frame.event === "done") return frame.data;
  }

  return null;
}

// 4. PixelTrace: check raw photo bytes against previously published photos.
async function runPixelTraceCheck(photoPath) {
  if (!photoPath) {
    console.log("[pixel-trace] Set SAMPLE_PHOTO_PATH to test duplicate photo checking.");

    return null;
  }

  const data = await readFile(photoPath);
  const result = await pcific.pixelTrace.checkPhoto({
    data,
    filename: "sample.jpg",
    contentType: "image/jpeg",
  });
  console.log("[pixel-trace]", result.level, result.message);

  return result;
}

// 5. Message Check: check canonical `text`, then verify the receipt before saving.
async function runMessageCheck() {
  const conversationId = "conv_8812";
  const senderId = "buyer_42";
  const text = "Hi, does the watch include spare links? Email me at buyer@example.com if easier.";

  const checked = await pcific.messageCheck.check({
    conversationId,
    text,
    sender: { id: senderId, role: "buyer" },
  });

  console.log("[message-check]", checked.verdict, "masked:", checked.maskedText);

  if (typeof checked.receipt === "string") {
    const verified = await pcific.messageCheck.verifyReceiptOnline({
      receipt: checked.receipt,
      text,
      maskedText: typeof checked.maskedText === "string" ? checked.maskedText : undefined,
      conversationId,
      senderId,
    });
    console.log("[message-check verify]", verified);
  }

  return checked;
}

// 6. Dispute Pack: record canonical minor-unit `price` (pence/cents) and canonical `text`.
async function runDisputePack() {
  const listingRef = "listing_226570";
  const orderId = "ord_90412";
  const buyerId = "buyer_42";

  const sale = await pcific.disputePack.recordSale({
    listingRef,
    buyerId,
    orderId,
    soldAt: new Date().toISOString(),
    // Minor units (845000 GBP pence = £8,450.00).
    price: { amount: 845000, currency: "GBP" },
  });

  await pcific.disputePack.recordMessage({
    listingRef,
    buyerId,
    role: "seller",
    messageId: "msg_1001",
    sentAt: new Date().toISOString(),
    text: "All original bracelet links and warranty card are in the box.",
  });

  console.log("[dispute-pack] recorded sale:", sale.sale?.id ?? orderId);

  return sale;
}

async function main() {
  const aiNotice = await pcific.getAiNotice();
  console.log("[aiNotice]", aiNotice || "(owner chose no AI notice)");

  const orbitResult = await runOrbit();
  await runSafeguard(orbitResult?.item);
  await runAskPcific();
  await runPixelTraceCheck(process.env.SAMPLE_PHOTO_PATH);
  await runMessageCheck();
  await runDisputePack();
}

main().catch((error) => {
  console.error("PCIFIC example failed:", error);
  process.exitCode = 1;
});
