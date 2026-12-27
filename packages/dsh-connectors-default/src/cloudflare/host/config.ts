import z from "@deepseek-ai/schemastery"

export const DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const MAX_UPLOAD_BYTES = 32 * 1024 * 1024

export const DEFAULT_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024

export interface CloudflareConfig {
  uploads: { maxBytes: number }
  downloads: { maxBytes: number }
}

export const Config: z<CloudflareConfig> = z.object({
  uploads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_UPLOAD_BYTES)
        .default(DEFAULT_MAX_UPLOAD_BYTES)
        .description(
          "The largest file cloudflare_put_r2_object reads from the place it runs in, and the largest value cloudflare_put_kv_value writes, in bytes. The connector's authenticated HTTP can carry at most 32 MiB.",
        ),
    })
    .description("Files uploaded to R2 and values written to Workers KV."),
  downloads: z
    .object({
      maxBytes: z
        .natural()
        .min(1)
        .max(MAX_DOWNLOAD_BYTES)
        .default(DEFAULT_MAX_DOWNLOAD_BYTES)
        .description(
          "The largest R2 object cloudflare_get_r2_object saves, the largest Workers KV value it reads, and the largest D1 SQL result it accepts, in bytes. A larger answer is refused.",
        ),
    })
    .description("Files and values downloaded from Cloudflare."),
}) as z<CloudflareConfig>
