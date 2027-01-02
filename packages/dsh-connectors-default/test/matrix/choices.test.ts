import { describe, expect, it } from "vitest"
import { ANN, BOB, BOT } from "./support/fake-matrix"
import { type MatrixSetup, matrixSetup } from "./support/setup"

const makeSpace = (setup: MatrixSetup, name: string, children: readonly string[]) => {
  const space = setup.fake.addRoom({ name })
  const state = (type: string, stateKey: string, content: Record<string, unknown>) =>
    setup.fake.addEvent(space.id, { type, sender: BOT.id, stateKey, content })
  state("m.room.create", "", { type: "m.space" })
  for (const child of children) state("m.space.child", child, { via: ["fake.test"] })
  return { ...space, remove: (child: string) => state("m.space.child", child, {}) }
}

async function load(setup: MatrixSetup) {
  const source = setup.connector.settingChoices?.rooms
  const record = setup.connectionStore.list()[0]
  if (source === undefined || record === undefined) throw new Error("no choices")
  const signal = new AbortController().signal
  const opened = await setup.open(record, signal)
  try {
    return await source.load({ connection: opened.connection as never, signal })
  } finally {
    await opened.release()
  }
}

describe("the rooms to pick from", () => {
  it("groups joined rooms by space, direct chats and the rest, and leaves out the spaces", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const dev = setup.fake.addRoom({ name: "Dev", alias: "#dev:fake.test" })
    setup.fake.join(dev.id, ANN.id)
    const boss = setup.fake.addRoom({ name: "Boss", encrypted: true })
    const hobby = setup.fake.addRoom({ name: "Hobby" })
    const dm = setup.fake.addRoom({})
    setup.fake.join(dm.id, ANN.id)
    setup.fake.setAccountData(BOT.id, "m.direct", { [ANN.id]: [dm.id] })
    const inner = makeSpace(setup, "Team", [dev.id])
    makeSpace(setup, "Work", [inner.id, boss.id])
    setup.fake.addRoom({ name: "Not joined", creator: BOB.id, members: [BOB.id] })
    const { groups, choices } = await load(setup)
    expect(groups.map((group) => group.label.en)).toEqual([
      "Work",
      "Work › Team",
      "Direct chats",
      "Other rooms",
    ])
    const labelOf = new Map(groups.map((group) => [group.id, group.label.en]))
    expect(
      choices.map((choice) => [choice.name, choice.groups.map((id) => labelOf.get(id))]),
    ).toEqual([
      [ANN.id, ["Direct chats"]],
      ["Boss", ["Work"]],
      ["Dev", ["Work › Team"]],
      ["Hobby", ["Other rooms"]],
    ])
    const byName = new Map(choices.map((choice) => [choice.name, choice]))
    expect(byName.get("Dev")).toMatchObject({
      id: dev.id,
      detail: { en: "2 members", ja: "2 人" },
      keywords: ["#dev:fake.test"],
    })
    expect(byName.get("Hobby")?.detail?.en).toBe("1 member")
    expect(byName.get("Hobby")?.id).toBe(hobby.id)
    expect(byName.get("Boss")?.warning?.en).toContain("encrypted")
    expect(byName.get("Dev")?.warning).toBeUndefined()
  })

  it("follows removed children and spaces that hold each other", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Room" })
    const first = makeSpace(setup, "First", [room.id])
    const second = makeSpace(setup, "Second", [first.id])
    setup.fake.addEvent(first.id, {
      type: "m.space.child",
      sender: BOT.id,
      stateKey: second.id,
      content: { via: ["fake.test"] },
    })
    const looped = await load(setup)
    expect(looped.groups.map((group) => group.label.en)).toEqual(["Second › First"])
    first.remove(room.id)
    const removed = await load(setup)
    expect(removed.groups.map((group) => group.label.en)).toEqual(["Other rooms"])
  })
})
