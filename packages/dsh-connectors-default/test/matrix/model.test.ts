import { describe, expect, it } from "vitest"
import {
  directRoomsOf,
  parseDirect,
  withDirectRoom,
  withoutDirectRoom,
} from "../../src/matrix/host/model/direct"
import {
  cursorJson,
  cursorOf,
  isEditEvent,
  MESSAGE_DIRECT,
  MESSAGE_MENTION,
  MESSAGE_ROOM,
  MESSAGE_THREAD_REPLY,
  mentionsUser,
  messageKindOf,
  threadRootOf,
} from "../../src/matrix/host/model/events"
import {
  isEventId,
  isRoomAlias,
  isRoomId,
  isUserId,
  parseMxc,
  requireEventId,
  requireRoomId,
  requireRoomIdOrAlias,
  requireUserId,
  requireVia,
} from "../../src/matrix/host/model/ids"
import { markdownToHtml } from "../../src/matrix/host/model/markdown"
import { showTime, snippetOf } from "../../src/matrix/host/model/text"

const BOT = "@bot:example.org"
const ANN = "@ann:example.org"

const event = (content: Record<string, unknown>, sender = ANN) => ({
  type: "m.room.message",
  sender,
  content,
})

describe("Matrix IDs", () => {
  it("finds the kind of an id and rejects a wrong one", () => {
    expect(isUserId("@ann:example.org")).toBe(true)
    expect(isRoomId("!room:example.org")).toBe(true)
    expect(isRoomId("!lo_4PFml4wm4UdIBXwIIWB5gmcPyFIuSoJie85NJqAg")).toBe(true)
    expect(isRoomAlias("#room:example.org")).toBe(true)
    expect(isEventId("$event")).toBe(true)
    expect(isUserId("ann:example.org")).toBe(false)
    expect(isRoomId("#room:example.org")).toBe(false)
    expect(isRoomId("!")).toBe(false)
    expect(isRoomAlias("!room:example.org")).toBe(false)
    expect(isEventId("event")).toBe(false)
  })

  it("refuses blank ids, control characters and the wrong prefix", () => {
    expect(() => requireRoomId("")).toThrow("room_id must be a room id like !abc:example.org")
    expect(() => requireRoomId(" #room:example.org ")).toThrow("room_id")
    expect(() => requireRoomIdOrAlias("room:example.org")).toThrow(
      "room_id_or_alias must be a room id or alias",
    )
    expect(() => requireEventId("abc")).toThrow("event_id must be an event id like $abc")
    expect(() => requireUserId("ann")).toThrow("user_id must be a user id like @ann:example.org")
    expect(() => requireVia("https://example.org")).toThrow("via must be a server name")
    expect(() => requireVia("a b")).toThrow("via must be a server name")
  })

  it("reads an mxc URI", () => {
    expect(parseMxc("mxc://example.org/abc")).toEqual({
      serverName: "example.org",
      mediaId: "abc",
    })
    expect(parseMxc("mxc://example.org/a/b")).toEqual({
      serverName: "example.org",
      mediaId: "a/b",
    })
    expect(() => parseMxc("https://example.org/abc")).toThrow("mxc must be an mxc URI")
    expect(() => parseMxc("mxc://example.org/")).toThrow("mxc must be an mxc URI")
    expect(() => parseMxc("mxc:///abc")).toThrow("mxc must be an mxc URI")
  })
})

describe("Markdown to Matrix HTML", () => {
  it("wraps plain text in a paragraph and escapes HTML", () => {
    expect(markdownToHtml("Hello")).toBe("<p>Hello</p>")
    expect(markdownToHtml("<b>Hello</b> & bye")).toBe("<p>&lt;b&gt;Hello&lt;/b&gt; &amp; bye</p>")
  })

  it("turns lines and paragraphs into HTML blocks", () => {
    expect(markdownToHtml("one\ntwo")).toBe("<p>one<br />two</p>")
    expect(markdownToHtml("one\n\ntwo")).toBe("<p>one</p>\n<p>two</p>")
  })

  it("makes bold, italic, code and links", () => {
    expect(markdownToHtml("**bold** and *italic* and `code`")).toBe(
      "<p><strong>bold</strong> and <em>italic</em> and <code>code</code></p>",
    )
    expect(markdownToHtml("[site](https://example.com/a?b=c)")).toBe(
      '<p><a href="https://example.com/a?b=c">site</a></p>',
    )
    expect(markdownToHtml("[mail](mailto:ann@example.org)")).toBe(
      '<p><a href="mailto:ann@example.org">mail</a></p>',
    )
  })

  it("does not make a link from a code or a script scheme", () => {
    expect(markdownToHtml("[x](javascript:alert(1))")).toBe("<p>[x](javascript:alert(1))</p>")
    expect(markdownToHtml("`<i>x</i>`")).toBe("<p><code>&lt;i&gt;x&lt;/i&gt;</code></p>")
  })

  it("keeps unmatched markers as text", () => {
    expect(markdownToHtml("*x")).toBe("<p>*x</p>")
    expect(markdownToHtml("**x")).toBe("<p>**x</p>")
    expect(markdownToHtml("`x")).toBe("<p>`x</p>")
  })

  it("makes lists", () => {
    expect(markdownToHtml("- one\n- two")).toBe("<ul>\n<li>one</li>\n<li>two</li>\n</ul>")
    expect(markdownToHtml("1. one\n2. two")).toBe("<ol>\n<li>one</li>\n<li>two</li>\n</ol>")
    expect(markdownToHtml("- one\n\n2. two")).toBe(
      "<ul>\n<li>one</li>\n</ul>\n<ol>\n<li>two</li>\n</ol>",
    )
  })

  it("makes quotes and code blocks", () => {
    expect(markdownToHtml("> first\n> second")).toBe(
      "<blockquote><p>first<br />second</p></blockquote>",
    )
    expect(markdownToHtml("```ts\n<b>const x = 1</b>\n```")).toBe(
      "<pre><code>&lt;b&gt;const x = 1&lt;/b&gt;</code></pre>",
    )
  })
})

describe("m.direct", () => {
  const direct = parseDirect({
    "@ann:example.org": ["!one:example.org"],
    "@bob:example.org": ["!two:example.org", "!three:example.org"],
  })

  it("lists the rooms and refuses a broken value", () => {
    expect(direct === undefined ? [] : directRoomsOf(direct)).toEqual([
      "!one:example.org",
      "!two:example.org",
      "!three:example.org",
    ])
    expect(parseDirect({ "@ann:example.org": "!one:example.org" })).toBeUndefined()
    expect(parseDirect({ "@ann:example.org": [1] })).toBeUndefined()
    expect(parseDirect(null)).toBeUndefined()
  })

  it("adds a room once and removes it from every user", () => {
    if (direct === undefined) throw new Error("no direct map")
    const added = withDirectRoom(direct, "@ann:example.org", "!two:example.org")
    expect(added).toEqual({
      "@ann:example.org": ["!one:example.org", "!two:example.org"],
      "@bob:example.org": ["!two:example.org", "!three:example.org"],
    })
    expect(withDirectRoom(added, "@ann:example.org", "!one:example.org")).toEqual(added)
    expect(withoutDirectRoom(added, "!two:example.org")).toEqual({
      "@ann:example.org": ["!one:example.org"],
      "@bob:example.org": ["!three:example.org"],
    })
    expect(withoutDirectRoom(added, "!missing:example.org")).toEqual(added)
  })
})

describe("message events", () => {
  const options = { me: BOT, direct: false, threadRelevant: false }

  it("finds the thread root and an edit", () => {
    const reply = event({
      msgtype: "m.text",
      body: "hi",
      "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
    })
    expect(threadRootOf(reply)).toBe("$root")
    expect(isEditEvent(reply)).toBe(false)
    expect(
      isEditEvent(
        event({
          msgtype: "m.text",
          body: "* hi",
          "m.relates_to": { rel_type: "m.replace", event_id: "$orig" },
        }),
      ),
    ).toBe(true)
    expect(
      threadRootOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { "m.in_reply_to": { event_id: "$orig" } },
        }),
      ),
    ).toBeUndefined()
  })

  it("reads user and room mentions from m.mentions only", () => {
    expect(mentionsUser(event({ body: `@${BOT}` }), BOT)).toBe(false)
    expect(mentionsUser(event({ body: "hi", "m.mentions": { user_ids: [BOT] } }), BOT)).toBe(true)
    expect(mentionsUser(event({ body: "hi", "m.mentions": { user_ids: [ANN] } }), BOT)).toBe(false)
    expect(mentionsUser(event({ body: "hi", "m.mentions": { room: true } }), BOT)).toBe(true)
  })

  it("selects one kind in the order mention, direct, thread reply", () => {
    expect(messageKindOf(event({ msgtype: "m.text", body: "hi" }), options)).toBe(MESSAGE_ROOM)
    expect(messageKindOf(event({}), options)).toBeUndefined()
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.mentions": { user_ids: [BOT] },
          "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
        }),
        { ...options, direct: true, threadRelevant: true },
      ),
    ).toBe(MESSAGE_MENTION)
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
        }),
        { ...options, direct: true, threadRelevant: true },
      ),
    ).toBe(MESSAGE_DIRECT)
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
        }),
        { ...options, threadRelevant: true },
      ),
    ).toBe(MESSAGE_THREAD_REPLY)
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { rel_type: "m.thread", event_id: "$root" },
        }),
        options,
      ),
    ).toBe(MESSAGE_ROOM)
  })

  it("does not make an event from an edit or a reaction, and takes a rich reply as a room message", () => {
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "* hi",
          "m.mentions": { user_ids: [BOT] },
          "m.relates_to": { rel_type: "m.replace", event_id: "$orig" },
        }),
        options,
      ),
    ).toBeUndefined()
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.mentions": { user_ids: [BOT] },
          "m.relates_to": { rel_type: "m.annotation", event_id: "$orig", key: "x" },
        }),
        options,
      ),
    ).toBeUndefined()
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { "m.in_reply_to": { event_id: "$orig" } },
        }),
        { ...options, direct: true },
      ),
    ).toBe(MESSAGE_DIRECT)
    expect(
      messageKindOf(
        event({
          msgtype: "m.text",
          body: "hi",
          "m.relates_to": { "m.in_reply_to": { event_id: "$orig" } },
        }),
        options,
      ),
    ).toBe(MESSAGE_ROOM)
  })
})

describe("the event cursor", () => {
  const cursor = cursorOf({
    since: "s2",
    joined: ["!room:example.org"],
    names: { "!room:example.org": "Room" },
    direct: ["!dm:example.org"],
    encrypted: ["!secret:example.org"],
    threads: { $root: true, $other: false },
  })

  it("round trips", () => {
    expect(cursor).toEqual({
      since: "s2",
      joined: ["!room:example.org"],
      names: { "!room:example.org": "Room" },
      direct: ["!dm:example.org"],
      encrypted: ["!secret:example.org"],
      threads: { $root: true, $other: false },
    })
    if (cursor === undefined) throw new Error("no cursor")
    expect(cursorJson(cursor)).toEqual({
      since: "s2",
      joined: ["!room:example.org"],
      names: { "!room:example.org": "Room" },
      direct: ["!dm:example.org"],
      encrypted: ["!secret:example.org"],
      threads: { $root: true, $other: false },
    })
  })

  it("refuses a cursor that is not one", () => {
    expect(cursorOf(undefined)).toBeUndefined()
    expect(cursorOf({ since: "s1" })).toBeUndefined()
    expect(
      cursorOf({
        since: 1,
        joined: [],
        names: {},
        direct: [],
        encrypted: [],
        threads: {},
      }),
    ).toBeUndefined()
    expect(
      cursorOf({
        since: "s",
        joined: [],
        names: {},
        direct: [],
        encrypted: [],
        threads: { $root: "yes" },
      }),
    ).toBeUndefined()
  })
})

describe("text helpers", () => {
  it("shortens text and shows a time", () => {
    expect(snippetOf("one\n\ntwo", 20)).toBe("one two")
    expect(snippetOf("abcdef", 4)).toBe("abc…")
    expect(showTime(1_000)).toBe("1970-01-01T00:00:01.000Z")
    expect(showTime(undefined)).toBe("?")
  })
})
