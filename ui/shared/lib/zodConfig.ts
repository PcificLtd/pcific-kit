import { config } from "zod/v4/core";

// Configure before route modules create schemas: even Zod's caught eval probe violates CSP.
config({ jitless: true });
