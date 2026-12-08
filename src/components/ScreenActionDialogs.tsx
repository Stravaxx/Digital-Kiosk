import type { ApiRecord } from "../api/adminApi"
import { useLocale } from "../../localization/react"
import { Button, Field, Modal, Notice, Select, Text } from "./ui"

export function ScreenTransferDialog({
  screenName,
  targetInstances,
  targetInstanceId,
  pending,
  error,
  onTargetChange,
  onConfirm,
  onClose,
}: {
  screenName: string
  targetInstances: ApiRecord[]
  targetInstanceId: string
  pending: boolean
  error: string
  onTargetChange: (value: string) => void
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useLocale()

  return (
    <Modal
      title={t("admin.screens.transferDisplay", { name: screenName })}
      onClose={onClose}
    >
      <div className="stack screen-action-dialog">
        <Notice tone="warning" title={t("admin.screens.transfer")}>
          {t("admin.screens.confirmTransfer")}
        </Notice>
        <Field
          label={t("admin.screens.destinationInstance", { name: screenName })}
        >
          <Select
            autoFocus
            value={targetInstanceId}
            disabled={pending}
            onChange={(event) => onTargetChange(event.target.value)}
          >
            <option value="">{t("admin.screens.transferTo")}</option>
            {targetInstances.map((instance) => (
              <option key={String(instance.id)} value={String(instance.id)}>
                {String(instance.name || instance.id)}
              </option>
            ))}
          </Select>
        </Field>
        {error ? (
          <Notice tone="danger" title={t("admin.screens.transferUnavailable")}>
            {error}
          </Notice>
        ) : null}
        <div className="button-row modal__footer">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!targetInstanceId || pending}
            onClick={onConfirm}
          >
            {pending ? t("admin.screens.transferring") : t("admin.screens.transfer")}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function ScreenDeleteDialog({
  screenName,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  screenName: string
  pending: boolean
  error: string
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useLocale()

  return (
    <Modal title={t("admin.screens.deleteDisplay")} onClose={onClose}>
      <div className="stack screen-action-dialog">
        <Text>{t("admin.screens.confirmDelete", { name: screenName })}</Text>
        {error ? (
          <Notice tone="danger" title={t("admin.screenDetail.operationFailed")}>
            {error}
          </Notice>
        ) : null}
        <div className="button-row modal__footer">
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" disabled={pending} onClick={onConfirm}>
            {pending ? t("admin.screens.deleting") : t("common.delete")}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
