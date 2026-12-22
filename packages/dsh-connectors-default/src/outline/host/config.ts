import z from "@deepseek-ai/schemastery"

export const DEFAULT_MAX_UPLOAD_BYTES = 1_000_000
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export const DEFAULT_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024

export interface OutlineConfig {
  uploads: { maxBytes: number }
  downloads: { maxBytes: number }
}

export const Config: z<OutlineConfig> = z.object({
  uploads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_UPLOAD_BYTES)
        .default(DEFAULT_MAX_UPLOAD_BYTES)
        .description(
          "The largest file outline_upload_attachment reads from a bot's environment, in bytes. Outline's own limit is FILE_STORAGE_UPLOAD_MAX_SIZE (1,000,000 by default); Outline still refuses a file above its limit.",
        ),
    })
    .description("Attachments the bots upload to Outline."),
  downloads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_DOWNLOAD_BYTES)
        .default(DEFAULT_MAX_DOWNLOAD_BYTES)
        .description(
          "The largest attachment outline_get_attachment saves into a bot's environment, in bytes. An attachment above it is not saved.",
        ),
    })
    .description("Attachments the bots download from Outline."),
}) as z<OutlineConfig>
