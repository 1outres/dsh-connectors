import type { ToolDefinition, ToolRegistry } from "@deepseek-ai/dsh-tools"
import { AgentToolRegistry } from "@deepseek-ai/dsh-tools/pipeline"

export type HostToolAgent = Parameters<AgentToolRegistry["set"]>[0]
type ToolAgent = HostToolAgent

export type HostToolAvailability = (agent: HostToolAgent) => ReadonlySet<string>

interface Offer {
  readonly definition: ToolDefinition
  readonly names: HostToolAvailability
}

export class HostAgentTools {
  private readonly registry = new AgentToolRegistry()
  private readonly offers = new Map<string, Offer>()
  private readonly agents = new Set<ToolAgent>()
  private readonly shown = new WeakMap<ToolAgent, string>()
  private readonly listeners = new Set<() => void>()
  private batchDepth = 0
  private batchChanged = false

  get entries(): Pick<ToolRegistry, "get" | "getAll"> {
    return this.registry
  }

  get offered(): (agent: ToolAgent) => readonly ToolDefinition[] {
    return (agent) => this.registry.getAll(agent)
  }

  register(definition: ToolDefinition, names: HostToolAvailability): () => void {
    if (this.offers.has(definition.name)) {
      throw new Error(`tool "${definition.name}" is already offered here`)
    }
    const dispose = this.registry.register(definition)
    this.offers.set(definition.name, { definition, names })
    this.refreshAgents()
    return () => {
      this.offers.delete(definition.name)
      dispose()
      this.refreshAgents()
    }
  }

  batch(work: () => void): void {
    this.batchDepth += 1
    try {
      work()
    } finally {
      this.batchDepth -= 1
      if (this.batchDepth === 0 && this.batchChanged) {
        this.batchChanged = false
        this.refreshAll()
      }
    }
  }

  refresh(agent: ToolAgent): void {
    this.agents.add(agent)
    const names: string[] = []
    const groups = new Map<HostToolAvailability, ReadonlySet<string>>()
    for (const offer of this.offers.values()) {
      let offered = groups.get(offer.names)
      if (offered === undefined) {
        offered = offer.names(agent)
        groups.set(offer.names, offered)
      }
      if (offered.has(offer.definition.name)) names.push(offer.definition.name)
    }
    const key = names.join("\u0000")
    if (this.shown.get(agent) === key) return
    this.shown.set(agent, key)
    this.registry.set(agent, names)
    for (const listener of [...this.listeners]) listener()
  }

  refreshAll(): void {
    for (const agent of [...this.agents]) this.refresh(agent)
  }

  forget(agent: ToolAgent): void {
    this.agents.delete(agent)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private refreshAgents(): void {
    if (this.batchDepth > 0) {
      this.batchChanged = true
      return
    }
    for (const agent of this.agents) this.refresh(agent)
  }
}
