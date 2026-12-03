import type { Photo } from "../ui/types";

export type Jump = { name: string; nonce: number };

export type Captured = { photos: string[]; code: string; previews: Photo[] };
