import type { ConnectorReadiness, EntryBlock, TargetRef } from "../../contract"
import { sameTarget } from "../../shared/entries"
import { blockText, type TextLabels } from "../../shared/hub-texts"
import type { HubOverview, HubPage, PageSubject } from "../../shared/hub-views"
import type { Translate } from "../dsh"
import type { HubFace } from "../face"
import type { PillTone } from "../ui"

export const WORKSPACE_KIND = "workspace"

export interface PageTexts {
  kindName(kindId: string): string
  everyPlace(kindId: string): string
  thisPlace(kindId: string): string
  pageTitle(page: Pick<HubPage, "subject" | "target">): string
  block(block: EntryBlock): string
}

export function pageTexts(
  face: Pick<HubFace, "t" | "text">,
  overview: HubOverview | undefined,
  page?: HubPage,
): PageTexts {
  const { t, text } = face
  const kindName = (kindId: string) => {
    const kind = overview?.kinds.find((candidate) => candidate.id === kindId)
    return kind === undefined ? kindId : text(kind.name)
  }
  const labels: TextLabels = {
    kind: (kindId) => ({ en: kindName(kindId) }),
    connector: (connectorId) =>
      page?.catalog.find((choice) => choice.id === connectorId)?.name ?? { en: connectorId },
    target: (target: TargetRef) =>
      overview?.targets.find((candidate) => sameTarget(candidate, target))?.title ??
      `${target.kind}/${target.id}`,
  }
  const everyPlace = (kindId: string) =>
    kindId === WORKSPACE_KIND
      ? t("scope.allWorkspaces")
      : t("scope.every", { kind: kindName(kindId) })
  const thisPlace = (kindId: string) =>
    kindId === WORKSPACE_KIND
      ? t("scope.thisWorkspace")
      : t("scope.this", { kind: kindName(kindId) })
  return {
    kindName,
    everyPlace,
    thisPlace,
    pageTitle: (page) =>
      page.subject.kind === "global"
        ? everyPlace(page.subject.targetKind)
        : (page.target?.title ?? ""),
    block: (block) => text(blockText(block, labels)),
  }
}

export function subjectKind(subject: PageSubject): string {
  return subject.kind === "global" ? subject.targetKind : subject.target.kind
}

export interface ReadinessShown {
  readonly tone: PillTone
  readonly label: string
}

export function readinessShown(
  t: Translate,
  readiness: ConnectorReadiness | undefined,
): ReadinessShown | undefined {
  switch (readiness?.state) {
    case undefined:
    case "disabled":
      return undefined
    case "ready":
      return { tone: "success", label: t("readiness.ready") }
    case "preparing":
      return { tone: "busy", label: t("readiness.preparing") }
    case "failed":
      return { tone: "danger", label: t("readiness.failed") }
    case "unavailable":
      return { tone: "warning", label: t(`readiness.unavailable.${readiness.cause}`) }
  }
}

export function failureText(t: Translate, cause: unknown): string {
  return t("failure", { message: cause instanceof Error ? cause.message : String(cause) })
}
