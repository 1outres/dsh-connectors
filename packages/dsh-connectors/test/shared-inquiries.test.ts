import { describe, expect, it } from "vitest"
import type { InquiryChoice } from "../src/contract"
import { INQUIRY_CHOICE_ID, MAX_INQUIRY_CHOICES } from "../src/contract"
import {
  INQUIRY_MAX_TTL_MS,
  INQUIRY_MIN_TTL_MS,
  inquiryRequestProblem,
  inquiryTtlProblem,
  inquiryUpdateProblem,
} from "../src/shared/inquiries"

const choice = (id: string, over: Partial<InquiryChoice> = {}): InquiryChoice => ({
  id,
  label: { en: id },
  tone: "neutral",
  ...over,
})

const request = (over: Record<string, unknown> = {}) => ({
  key: "thread:1",
  title: { en: "Allow?" },
  body: "Please choose.",
  choices: [choice("yes", { tone: "allow" as const }), choice("no", { tone: "deny" as const })],
  ttlMs: INQUIRY_MIN_TTL_MS,
  context: {},
  data: { thread: "1" },
  ...over,
})

describe("inquiry ttl", () => {
  it("accepts one minute through thirty days", () => {
    expect(inquiryTtlProblem(INQUIRY_MIN_TTL_MS)).toBeUndefined()
    expect(inquiryTtlProblem(INQUIRY_MAX_TTL_MS)).toBeUndefined()
  })

  it("refuses values outside that range or not an integer", () => {
    expect(inquiryTtlProblem(INQUIRY_MIN_TTL_MS - 1)).toBe(
      `ttlMs must be between ${INQUIRY_MIN_TTL_MS} and ${INQUIRY_MAX_TTL_MS} ms`,
    )
    expect(inquiryTtlProblem(INQUIRY_MAX_TTL_MS + 1)).toBe(
      `ttlMs must be between ${INQUIRY_MIN_TTL_MS} and ${INQUIRY_MAX_TTL_MS} ms`,
    )
    expect(inquiryTtlProblem(INQUIRY_MIN_TTL_MS + 0.5)).toBe("ttlMs must be an integer")
  })
})

describe("inquiry requests", () => {
  it("accepts a complete request", () => {
    expect(inquiryRequestProblem(request() as never)).toBeUndefined()
  })

  it("refuses empty keys, titles, bodies and choices", () => {
    expect(inquiryRequestProblem(request({ key: "" }) as never)).toBe("the inquiry key is empty")
    expect(inquiryRequestProblem(request({ title: { en: "" } }) as never)).toBe(
      "the inquiry title has no English text",
    )
    expect(inquiryRequestProblem(request({ body: 1 }) as never)).toBe(
      "the inquiry body is not text",
    )
    expect(inquiryRequestProblem(request({ choices: [] }) as never)).toBe(
      "the inquiry has no choices",
    )
  })

  it("refuses choices with empty or repeated ids and unknown tones", () => {
    expect(inquiryRequestProblem(request({ choices: [choice("")] }) as never)).toBe(
      "an inquiry choice has no id",
    )
    expect(
      inquiryRequestProblem(request({ choices: [choice("yes"), choice("yes")] }) as never),
    ).toBe('the inquiry choice "yes" is listed twice')
    expect(
      inquiryRequestProblem(
        request({ choices: [choice("yes", { tone: "maybe" as never })] }) as never,
      ),
    ).toBe('the inquiry choice "yes" has an unknown tone')
    expect(inquiryRequestProblem(request({ choices: [{ id: "yes" }] }) as never)).toBe(
      'the inquiry choice "yes" has no English label',
    )
  })

  it("checks choice ids against the pattern and limits the number of choices", () => {
    expect(INQUIRY_CHOICE_ID.test("yes")).toBe(true)
    expect(INQUIRY_CHOICE_ID.test("allow-1")).toBe(true)
    expect(INQUIRY_CHOICE_ID.test("a".repeat(32))).toBe(true)
    expect(
      inquiryRequestProblem(request({ choices: [choice("allow-1")] }) as never),
    ).toBeUndefined()
    for (const id of ["Yes", "1yes", "yes_x", "a".repeat(33)]) {
      expect(INQUIRY_CHOICE_ID.test(id)).toBe(false)
      expect(inquiryRequestProblem(request({ choices: [choice(id)] }) as never)).toBe(
        `the inquiry choice "${id}" has an invalid id`,
      )
    }
    const tooMany = Array.from({ length: MAX_INQUIRY_CHOICES + 1 }, (_, index) =>
      choice(`choice-${index}`),
    )
    expect(inquiryRequestProblem(request({ choices: tooMany }) as never)).toBe(
      `the inquiry has more than ${MAX_INQUIRY_CHOICES} choices`,
    )
  })

  it("refuses data that is not JSON and invalid context", () => {
    expect(inquiryRequestProblem(request({ data: undefined }) as never)).toBe(
      "the inquiry data is not JSON",
    )
    expect(inquiryRequestProblem(request({ context: { entryId: "" } }) as never)).toBe(
      "the inquiry context has an empty entry id",
    )
    expect(inquiryRequestProblem(request({ context: { connectionId: 1 } }) as never)).toBe(
      "the inquiry context has an empty connection id",
    )
  })

  it("validates updates and keeps ttl checks on open", () => {
    expect(inquiryUpdateProblem({ body: "new", data: null })).toBeUndefined()
    expect(inquiryUpdateProblem({ body: 1, data: null } as never)).toBe(
      "the inquiry body is not text",
    )
    expect(inquiryUpdateProblem({ body: "new", data: undefined } as never)).toBe(
      "the inquiry data is not JSON",
    )
  })
})
