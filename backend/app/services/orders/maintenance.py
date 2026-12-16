"""过户资料维护（026）：三组业务日期 + 各组维护人/时间，附件复用 order_attachments。

组状态由「日期 + 该组至少一份材料」派生，不落库（C3 口径唯一）；
保存只写日期与该组维护人/时间，上传/移除走既有附件接口，互不影响、不阻塞放款登记。
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import MortgageOrder, OrderAttachment, OrderTransferMaintenance
from app.schemas.order import (
    AttachmentResponse,
    MaintenanceGroupKey,
    MaintenanceState,
    TransferMaintenanceGroup,
    TransferMaintenanceResponse,
    TransferMaintenanceUpdate,
)
from app.services.auth import CurrentUser
from app.services.banks.common import today_shanghai
from app.services.orders.common import (
    STAGE_DISBURSED,
    add_event,
    ensure_order_writable,
    ensure_transfer_write_permission,
    order_or_404,
    record_order_audit,
    serialize_attachment,
)
from app.services.orders.lifecycle import OrderAction, assert_action

MSG_GROUP_INVALID = "维护分组不合法"
MSG_DATE_OUT_OF_RANGE = "日期需在 2000-01-01 至今天之间"
MIN_MAINTENANCE_DATE = date(2000, 1, 1)


@dataclass(frozen=True)
class _GroupSpec:
    """单组配置：组名、日期/维护人字段名、该组资料位（附件分类）。"""

    key: MaintenanceGroupKey
    name: str
    date_field: str
    saved_at_field: str
    saved_by_id_field: str
    saved_by_name_field: str
    slot_categories: tuple[str, ...]


GROUP_SPECS: dict[MaintenanceGroupKey, _GroupSpec] = {
    "transfer": _GroupSpec(
        key="transfer",
        name="过户信息",
        date_field="transfer_date",
        saved_at_field="transfer_saved_at",
        saved_by_id_field="transfer_saved_by_id",
        saved_by_name_field="transfer_saved_by_name",
        slot_categories=("receipt",),
    ),
    "certificate": _GroupSpec(
        key="certificate",
        name="新产证信息",
        date_field="cert_date",
        saved_at_field="cert_saved_at",
        saved_by_id_field="cert_saved_by_id",
        saved_by_name_field="cert_saved_by_name",
        slot_categories=("new_property", "property_survey", "mortgage_certificate"),
    ),
    "release": _GroupSpec(
        key="release",
        name="撤押信息",
        date_field="release_date",
        saved_at_field="release_saved_at",
        saved_by_id_field="release_saved_by_id",
        saved_by_name_field="release_saved_by_name",
        slot_categories=("release_property_survey",),
    ),
}


def maintenance_state(value: date | None, has_files: bool) -> MaintenanceState:
    """§4.2 状态规则：日期 + 至少一份材料 = done；任一要素 = partial；全空 = none。"""
    if value is not None and has_files:
        return "done"
    if value is not None or has_files:
        return "partial"
    return "none"


def _latest_disbursed_attachments(db: Session, order_id: int) -> dict[str, OrderAttachment]:
    """该订单放款阶段附件的最新一条按分类索引；同分类历史多条只展示最新。"""
    rows = db.scalars(
        select(OrderAttachment)
        .where(
            OrderAttachment.order_id == order_id,
            OrderAttachment.attachment_stage == STAGE_DISBURSED,
        )
        .order_by(OrderAttachment.uploaded_at.desc(), OrderAttachment.id.desc())
    ).all()
    latest: dict[str, OrderAttachment] = {}
    for item in rows:
        latest.setdefault(item.category, item)
    return latest


def get_or_serialize_maintenance(
    db: Session,
    order: MortgageOrder,
    attachments: Sequence[OrderAttachment] | None = None,
) -> TransferMaintenanceResponse:
    """构造维护快照；详情序列化时复用已查出的附件，不额外查询。"""
    row = db.scalar(
        select(OrderTransferMaintenance).where(OrderTransferMaintenance.order_id == order.id)
    )
    latest: dict[str, OrderAttachment] = {}
    if attachments is None:
        latest = _latest_disbursed_attachments(db, order.id)
    else:
        for item in attachments:
            if item.attachment_stage != STAGE_DISBURSED:
                continue
            current = latest.get(item.category)
            if current is None or (item.uploaded_at, item.id) > (
                current.uploaded_at,
                current.id,
            ):
                latest[item.category] = item

    groups: list[TransferMaintenanceGroup] = []
    maintained_count = 0
    for spec in GROUP_SPECS.values():
        value = getattr(row, spec.date_field) if row is not None else None
        slots: dict[str, AttachmentResponse | None] = {}
        has_files = False
        for category in spec.slot_categories:
            attachment = latest.get(category)
            slots[category] = serialize_attachment(attachment) if attachment else None
            has_files = has_files or attachment is not None
        state = maintenance_state(value, has_files)
        if state == "done":
            maintained_count += 1
        groups.append(
            TransferMaintenanceGroup(
                key=spec.key,
                name=spec.name,
                state=state,
                date=value,
                saved_at=getattr(row, spec.saved_at_field) if row is not None else None,
                saved_by_name=(getattr(row, spec.saved_by_name_field) if row is not None else None),
                slots=slots,
            )
        )
    return TransferMaintenanceResponse(maintained_count=maintained_count, groups=groups)


def _validate_date(value: date | None) -> None:
    """日期边界：2000-01-01 ≤ d ≤ 今天（Asia/Shanghai），越界按 42245 返回。"""
    if value is None:
        return
    if value < MIN_MAINTENANCE_DATE or value > today_shanghai():
        raise AppError(
            MSG_DATE_OUT_OF_RANGE,
            code=42245,
            status_code=422,
            field_errors={"date": MSG_DATE_OUT_OF_RANGE},
        )


def save_group_date(
    db: Session,
    current: CurrentUser,
    order_id: int,
    group: str,
    payload: TransferMaintenanceUpdate,
    request: Request,
) -> TransferMaintenanceResponse:
    """覆盖式保存单组日期：校验 → 订单行锁 → upsert → 事件 + 审计，同事务提交。"""
    spec = GROUP_SPECS.get(group)  # type: ignore[arg-type]
    if spec is None:
        raise AppError(MSG_GROUP_INVALID, code=42244, status_code=422)
    order = order_or_404(db, order_id, for_update=True)
    ensure_order_writable(order, current)
    ensure_transfer_write_permission(order, current)
    assert_action(db, order, OrderAction.MAINTAIN_TRANSFER)
    value = payload.date
    _validate_date(value)

    row = db.scalar(
        select(OrderTransferMaintenance).where(OrderTransferMaintenance.order_id == order.id)
    )
    previous = getattr(row, spec.date_field) if row is not None else None
    now = datetime.now(UTC)
    if row is None:
        row = OrderTransferMaintenance(order_id=order.id)
        db.add(row)
    setattr(row, spec.date_field, value)
    setattr(row, spec.saved_at_field, now)
    setattr(row, spec.saved_by_id_field, current.id)
    setattr(row, spec.saved_by_name_field, current.name)
    db.flush()

    add_event(
        db,
        order,
        "transfer_maintenance_saved",
        "过户资料维护",
        description=f"过户资料维护 · {spec.name}已保存",
        actor=current,
    )
    record_order_audit(
        db,
        request,
        current,
        "order.transfer_maintenance.update",
        order,
        f"保存{spec.name}",
        before={"group": group, "date": previous.isoformat() if previous else None},
        after={
            "group": group,
            "date": value.isoformat() if value else None,
            "saved_at": now.isoformat(),
            "saved_by_name": current.name,
        },
    )
    db.commit()
    return get_or_serialize_maintenance(db, order)
