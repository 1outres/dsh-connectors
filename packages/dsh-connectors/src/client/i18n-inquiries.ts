export const inquiriesEn = {
  "inquiries.title": "Waiting for your answer",
  "inquiries.left": "{days} days left",
  "inquiries.lastDay": "Ends today",
  "inquiries.answering": "Answering…",
} as const

export const inquiriesJa: { readonly [Key in keyof typeof inquiriesEn]: string } = {
  "inquiries.title": "あなたの答えを待っています",
  "inquiries.left": "あと {days} 日",
  "inquiries.lastDay": "今日で終わります",
  "inquiries.answering": "答えています…",
}
