import { MAX_CONNECTION_LABEL } from "../../contract"
import { useFace } from "../face"
import { BlockRow, TextInput } from "../ui"
import type { AccountNameRule } from "./account-name"

const HELP = {
  optional: "signIn.labelHelp",
  required: "signIn.labelRequired",
} as const

export function AccountNameField(props: {
  readonly rule: AccountNameRule
  readonly value: string
  readonly disabled?: boolean
  onChange(value: string): void
}) {
  const { t } = useFace()
  if (props.rule === "none") return null
  return (
    <BlockRow label={t("signIn.label")} meta={t(HELP[props.rule])}>
      <TextInput
        value={props.value}
        onChange={props.onChange}
        label={t("signIn.label")}
        maxLength={MAX_CONNECTION_LABEL}
        disabled={props.disabled}
      />
    </BlockRow>
  )
}
