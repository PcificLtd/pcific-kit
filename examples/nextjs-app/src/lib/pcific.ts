import { createPcificClient, type PcificClient } from "@pcific/sdk";

let cachedClient: PcificClient | undefined;

export function getPcific(): PcificClient {
  if (!cachedClient) {
    cachedClient = createPcificClient({
      baseUrl: process.env.PCIFIC_BASE_URL,
      marketplaceId: process.env.PCIFIC_MARKETPLACE_ID,
    });
  }

  return cachedClient;
}

export { PcificApiError, PcificConfigError, verifyWebhookSignature } from "@pcific/sdk";
