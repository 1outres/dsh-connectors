import type { ReactNode } from "react"
import { activeFace, FaceContext } from "./face"
import { useObservable } from "./hooks"

export function ActiveFace(props: { readonly children: ReactNode }) {
  const face = useObservable(activeFace)
  if (face === undefined) {
    return (
      <p className="dshc-ui-error" role="alert">
        The connector platform is not running in this page.
      </p>
    )
  }
  return <FaceContext.Provider value={face}>{props.children}</FaceContext.Provider>
}
