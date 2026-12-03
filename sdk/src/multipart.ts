export interface UploadFileDescriptor {
  data: Blob | Uint8Array | ArrayBuffer;
  filename?: string;
  contentType?: string;
}

export type UploadInput = Blob | Uint8Array | ArrayBuffer | UploadFileDescriptor;

export interface NormalizedUpload {
  blob: Blob;
  filename: string;
  contentType: string;
}

function isFileLike(value: Blob | Uint8Array | ArrayBuffer): value is File {
  return typeof File !== "undefined" && value instanceof File;
}

function isDescriptor(value: UploadInput): value is UploadFileDescriptor {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Blob) &&
    !(value instanceof Uint8Array) &&
    !(value instanceof ArrayBuffer) &&
    "data" in value
  );
}

function toArrayBufferSlice(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}

/**
 * Normalizes Blob, File, Uint8Array, ArrayBuffer, or descriptor objects into a Blob with filename and contentType.
 */
export function normalizeUpload(
  input: UploadInput,
  defaultFilename = "upload.jpg",
  defaultContentType = "application/octet-stream",
): NormalizedUpload {
  if (isDescriptor(input)) {
    const contentType =
      input.contentType ??
      (input.data instanceof Blob && input.data.type ? input.data.type : defaultContentType);

    const filename =
      input.filename ?? (isFileLike(input.data) && input.data.name ? input.data.name : defaultFilename);

    const blob =
      input.data instanceof Blob
        ? input.data.type === contentType
          ? input.data
          : new Blob([input.data], { type: contentType })
        : input.data instanceof Uint8Array
          ? new Blob([toArrayBufferSlice(input.data)], { type: contentType })
          : new Blob([input.data], { type: contentType });

    return { blob, filename, contentType };
  }

  if (input instanceof Blob) {
    const contentType = input.type || defaultContentType;
    const filename = isFileLike(input) && input.name ? input.name : defaultFilename;

    return { blob: input, filename, contentType };
  }

  if (input instanceof Uint8Array) {
    return {
      blob: new Blob([toArrayBufferSlice(input)], { type: defaultContentType }),
      filename: defaultFilename,
      contentType: defaultContentType,
    };
  }

  return {
    blob: new Blob([input], { type: defaultContentType }),
    filename: defaultFilename,
    contentType: defaultContentType,
  };
}

/**
 * Serializes a FormData instance to exact bytes and its boundary Content-Type header
 * so request signing covers the exact transmitted payload.
 */
export async function serializeFormData(
  formData: FormData,
): Promise<{ body: Uint8Array; contentType: string }> {
  const response = new Response(formData);
  const contentType = response.headers.get("content-type") ?? "multipart/form-data";
  const body = new Uint8Array(await response.arrayBuffer());

  return { body, contentType };
}
