import { verifyWebhookSignature } from "@/lib/pcific";

export async function POST(request: Request) {
  const secret = process.env.PCIFIC_WEBHOOK_SECRET?.trim();

  if (!secret) {
    return Response.json(
      {
        error: "PCIFIC_WEBHOOK_SECRET is not configured.",
        tryThis: "Set PCIFIC_WEBHOOK_SECRET from `npx pcific webhooks listen` or Dashboard > Webhooks.",
      },
      { status: 500 },
    );
  }

  const rawBody = await request.text();
  const signatureHeader = request.headers.get("pcific-signature") ?? "";

  const verified = await verifyWebhookSignature({
    rawBody,
    signatureHeader,
    secret,
  });

  if (!verified.valid) {
    return Response.json(
      {
        error: "Invalid PCIFIC webhook signature.",
        tryThis: "Ensure PCIFIC_WEBHOOK_SECRET matches the signing secret used to deliver this webhook.",
      },
      { status: 401 },
    );
  }

  // SAFETY: Webhook payload is valid JSON verified by HMAC signature above.
  const event = JSON.parse(rawBody) as { id?: string; type?: string };

  return Response.json({ received: true, eventId: event.id ?? null, eventType: event.type ?? null });
}
