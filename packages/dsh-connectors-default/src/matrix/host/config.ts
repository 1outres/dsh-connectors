import z from "@deepseek-ai/schemastery"

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export const DEFAULT_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024

export interface MatrixConfig {
  uploads: { maxBytes: number }
  downloads: { maxBytes: number }
}

export const Config: z<MatrixConfig> = z.object({
  uploads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_UPLOAD_BYTES)
        .default(DEFAULT_MAX_UPLOAD_BYTES)
        .description(
          "The largest file matrix_send_media reads from the place it runs in, in bytes.",
        ),
    })
    .description("Files uploaded to Matrix."),
  downloads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_DOWNLOAD_BYTES)
        .default(DEFAULT_MAX_DOWNLOAD_BYTES)
        .description(
          "The largest file matrix_download_media saves into the place it runs in, in bytes. A file above it is not saved.",
        ),
    })
    .description("Files downloaded from Matrix."),
}) as z<MatrixConfig>
