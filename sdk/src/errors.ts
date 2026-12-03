import type { JsonValue } from "./json.js";

export interface PcificProblem {
  path?: string;
  where?: string;
  problem?: string;
  tryThis?: string;
  category?: string;
}

export interface PcificApiErrorInit {
  status: number;
  code: string;
  error: string;
  tryThis: string;
  where?: string;
  retryable?: boolean;
  problems?: PcificProblem[];
  requestId?: string;
  existingId?: string;
  rawBody?: JsonValue;
}

export class PcificConfigError extends Error {
  readonly code: string;
  readonly tryThis: string;

  constructor(message: string, options: { code?: string; tryThis?: string } = {}) {
    super(message);
    this.name = "PcificConfigError";
    this.code = options.code ?? "PCIFIC_CONFIG_ERROR";
    this.tryThis = options.tryThis ?? "Check your PCIFIC API key and PCIFIC_MODE environment variables.";
  }
}

export class PcificApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly error: string;
  readonly tryThis: string;
  readonly where?: string;
  readonly retryable: boolean;
  readonly problems: PcificProblem[];
  readonly requestId?: string;
  readonly existingId?: string;
  readonly rawBody?: JsonValue;

  constructor(init: PcificApiErrorInit) {
    super(init.tryThis ? `${init.error} ${init.tryThis}` : init.error);
    this.name = "PcificApiError";
    this.status = init.status;
    this.code = init.code;
    this.error = init.error;
    this.tryThis = init.tryThis;
    this.where = init.where;
    this.retryable = init.retryable ?? false;
    this.problems = init.problems ?? [];
    this.requestId = init.requestId;
    this.existingId = init.existingId;
    this.rawBody = init.rawBody;
  }
}

export class PcificStreamError extends Error {
  readonly code?: string;
  readonly tryThis?: string;
  readonly payload?: JsonValue;

  constructor(message: string, options: { code?: string; tryThis?: string; payload?: JsonValue } = {}) {
    super(message);
    this.name = "PcificStreamError";
    this.code = options.code;
    this.tryThis = options.tryThis;
    this.payload = options.payload;
  }
}
