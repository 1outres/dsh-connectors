import z from "@deepseek-ai/schemastery"

export const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export const DEFAULT_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024

export interface MattermostConfig {
  uploads: { maxBytes: number }
  downloads: { maxBytes: number }
}

export const Config: z<MattermostConfig> = z.object({
  uploads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_UPLOAD_BYTES)
        .default(DEFAULT_MAX_UPLOAD_BYTES)
        .description(
          "The largest file mattermost_upload_file reads from the place it runs in, in bytes. Mattermost's own limit (FileSettings.MaxFileSize, 100 MiB by default) still applies.",
        ),
    })
    .description("Files uploaded to Mattermost."),
  downloads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_DOWNLOAD_BYTES)
        .default(DEFAULT_MAX_DOWNLOAD_BYTES)
        .description(
          "The largest file mattermost_get_file saves into the place it runs in, in bytes. A file above it is not saved.",
        ),
    })
    .description("Files downloaded from Mattermost."),
}) as z<MattermostConfig>
