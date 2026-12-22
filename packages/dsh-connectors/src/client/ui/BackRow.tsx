import { IconChevronLeft } from "../icons"

export function BackRow({ label, onBack }: { readonly label: string; onBack(): void }) {
  return (
    <button type="button" className="dshc-ui-back" onClick={onBack} data-dshc-page-back="">
      <IconChevronLeft size={14} />
      {label}
    </button>
  )
}
