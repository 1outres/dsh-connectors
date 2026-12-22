import type { HubPage, InquiryView } from "../../shared/hub-views"
import { FaceContext, type HubFace, useFace } from "../face"
import { useObservable } from "../hooks"
import { useAction } from "../pages/use-action"
import type { PageNoticesProps } from "../slot-contract"
import { BlockRow, Button, Group, NoteRow, Tag } from "../ui"
import { choiceLook, daysLeft, inquiriesForPage, inquiryWhere } from "./model"

export interface InquiriesNoticeFace {
  readonly face: HubFace
}

export function InquiriesNotice(props: PageNoticesProps & InquiriesNoticeFace) {
  return (
    <FaceContext.Provider value={props.face}>
      <InquiriesList page={props.page} />
    </FaceContext.Provider>
  )
}

function InquiriesList(props: { readonly page: HubPage }) {
  const face = useFace()
  const snapshot = useObservable(face.client.inquiries)
  if (snapshot.status !== "ready") return null
  const shown = inquiriesForPage(snapshot.value.inquiries, props.page)
  if (shown.length === 0) return null
  return (
    <Group
      title={face.t("inquiries.title")}
      tag={<Tag>{String(shown.length)}</Tag>}
      marks={{ "data-dshc-inquiries": "" }}
    >
      {shown.map((inquiry) => (
        <InquiryRow key={inquiry.id} inquiry={inquiry} page={props.page} />
      ))}
    </Group>
  )
}

function InquiryRow(props: { readonly inquiry: InquiryView; readonly page: HubPage }) {
  const face = useFace()
  const { t } = face
  const { inquiry } = props
  const accounts = useObservable(face.client.accounts)
  const action = useAction()
  const where = inquiryWhere(
    inquiry,
    props.page,
    accounts.status === "ready" ? accounts.value.connections : [],
  )
  const days = daysLeft(inquiry.expiresAt, Date.now())
  const meta = [
    where.connector === undefined ? undefined : face.text(where.connector),
    where.account,
    days === 0 ? t("inquiries.lastDay") : t("inquiries.left", { days }),
  ]
    .filter((part) => part !== undefined)
    .join(" · ")
  const answer = (choice: string) =>
    action.run(async () => {
      const reply = await face.client.inquiryActions.answer(inquiry.id, choice)
      return reply.ok ? { ok: true, entryId: inquiry.id } : reply
    })
  return (
    <BlockRow
      label={face.text(inquiry.title)}
      meta={meta}
      marks={{ "data-dshc-inquiry": inquiry.id }}
    >
      {inquiry.body !== "" && <p className="dshc-inquiry-body">{inquiry.body}</p>}
      <div className="dshc-actions dshc-inquiry-choices">
        {inquiry.choices.map((choice) => {
          const look = choiceLook(choice)
          return (
            <Button
              key={choice.id}
              variant={look.variant}
              {...(look.tone === undefined ? {} : { tone: look.tone })}
              disabled={action.busy}
              onClick={() => void answer(choice.id)}
              marks={{ "data-dshc-inquiry-choice": choice.id }}
            >
              {face.text(choice.label)}
            </Button>
          )
        })}
      </div>
      {action.error !== null && <NoteRow text={action.error} tone="danger" />}
    </BlockRow>
  )
}
