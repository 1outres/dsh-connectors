import z from "@deepseek-ai/schemastery"

export const DEFAULT_MAX_UPLOAD_BYTES = 5_242_880
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

export const DEFAULT_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024

export interface RedmineConfig {
  uploads: { maxBytes: number }
  downloads: { maxBytes: number }
}

export const Config: z<RedmineConfig> = z.object({
  uploads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_UPLOAD_BYTES)
        .default(DEFAULT_MAX_UPLOAD_BYTES)
        .description(
          "The largest file redmine_upload_file reads from a bot's environment, in bytes. Redmine's own limit (Administration → Settings → General → Maximum attachment size, 5120 KB by default) still applies.",
        ),
    })
    .description("Attachments the bots upload to Redmine."),
  downloads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_DOWNLOAD_BYTES)
        .default(DEFAULT_MAX_DOWNLOAD_BYTES)
        .description(
          "The largest attachment redmine_get_attachment saves into a bot's environment, in bytes. An attachment above it is not saved.",
        ),
    })
    .description("Attachments the bots download from Redmine."),
}) as z<RedmineConfig>
