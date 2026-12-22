import { z } from "zod"
import { INQUIRY_ID, type Inquiry } from "../../contract"

const time = z.number().int().nonnegative()

const textSchema = z.strictObject({
  en: z.string(),
  ja: z.string().optional(),
})

const choiceSchema = z.strictObject({
  id: z.string().min(1),
  label: textSchema,
  tone: z.enum(["neutral", "allow", "deny"]),
})

const contextSchema = z.strictObject({
  entryId: z.string().min(1).optional(),
  connectionId: z.string().min(1).optional(),
})

const originSchema = z.strictObject({
  surface: z.string().min(1),
  who: z.string().min(1).optional(),
})

const answerSchema = z.strictObject({
  choice: z.string().min(1),
  at: time,
  origin: originSchema,
})

const statusSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("open") }),
  z.strictObject({
    state: z.literal("answered"),
    answer: answerSchema,
  }),
  z.strictObject({ state: z.literal("expired"), at: time }),
  z.strictObject({ state: z.literal("withdrawn"), at: time }),
])

export const inquiryRecordSchema: z.ZodType<Inquiry> = z.strictObject({
  id: z.string().regex(INQUIRY_ID),
  owner: z.string().min(1),
  key: z.string().min(1),
  title: textSchema,
  body: z.string(),
  choices: z.array(choiceSchema),
  context: contextSchema,
  data: z.json(),
  createdAt: time,
  updatedAt: time,
  expiresAt: time,
  status: statusSchema,
})
