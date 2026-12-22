import z from "@deepseek-ai/schemastery"
import { DEFAULT_DRIVE_BYTES, driveLimitsOf } from "./drive/limits"
import { developmentEndpoints, GOOGLE_ENDPOINTS, type GoogleEndpoints } from "./endpoints"

export interface GoogleConfig {
  development: { googleOrigin: string }
  drive: { maxDownloadBytes: number; maxUploadBytes: number }
}

export const Config: z<GoogleConfig> = z.object({
  development: z
    .object({
      googleOrigin: z
        .string()
        .default("")
        .description(
          "Development and tests only: an origin serving a fake Google (OAuth, userinfo, Gmail and Calendar under Google's own paths). Empty (the default) uses Google itself. Accounts signed in at one are never refreshed at the other.",
        ),
    })
    .description("Development settings; leave them empty in a real deployment."),
  drive: z
    .object({
      maxDownloadBytes: z
        .number()
        .default(DEFAULT_DRIVE_BYTES)
        .description(
          "The largest file Google Drive gives to the tools and to gdrive_save_file, in bytes.",
        ),
      maxUploadBytes: z
        .number()
        .default(DEFAULT_DRIVE_BYTES)
        .description(
          "The largest file gdrive_upload_file and the changing tools send to Google Drive, in bytes.",
        ),
    })
    .description("Limits of the Google Drive connector; each from 1 byte to 1 GiB."),
}) as z<GoogleConfig>

export function googleEndpointsOf(config: GoogleConfig): GoogleEndpoints {
  const origin = config.development.googleOrigin.trim()
  return origin === "" ? GOOGLE_ENDPOINTS : developmentEndpoints(origin)
}

export function googleDriveLimitsOf(config: GoogleConfig) {
  return driveLimitsOf(config.drive.maxDownloadBytes, config.drive.maxUploadBytes)
}

export const GOOGLE_DEV_WARNING = (origin: string) =>
  `connector-google: using the development Google at ${origin}, not Google`
