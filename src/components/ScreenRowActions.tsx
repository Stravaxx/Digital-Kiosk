import { ArrowRightLeft, Settings, Trash2 } from "lucide-react"
import { NavLink } from "react-router-dom"
import { IconButton } from "./ui"

export function ScreenRowActions({
  screenId,
  detailsLabel,
  transferLabel,
  deleteLabel,
  canWrite,
  canTransfer,
  deletePending,
  onTransfer,
  onDelete,
}: {
  screenId: string
  detailsLabel: string
  transferLabel: string
  deleteLabel: string
  canWrite: boolean
  canTransfer: boolean
  deletePending: boolean
  onTransfer: () => void
  onDelete: () => void
}) {
  return (
    <div className="button-row screen-row-actions">
      <NavLink
        className="icon-button"
        to={`/screens/${encodeURIComponent(screenId)}`}
        aria-label={detailsLabel}
        title={detailsLabel}
      >
        <Settings aria-hidden="true" />
      </NavLink>
      {canWrite ? (
        <>
          <IconButton
            label={transferLabel}
            disabled={!canTransfer}
            onClick={onTransfer}
          >
            <ArrowRightLeft aria-hidden="true" />
          </IconButton>
          <IconButton
            className="icon-button icon-button--danger"
            label={deleteLabel}
            disabled={deletePending}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
          </IconButton>
        </>
      ) : null}
    </div>
  )
}
