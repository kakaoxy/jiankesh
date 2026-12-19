"""工作台报单人分组（058 §5.3）：仅财务 / 管理员可维护，一人最多一组。"""

from __future__ import annotations

from typing import Any

from fastapi import Request
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import (
    User,
    WorkbenchReporterGroup,
    WorkbenchReporterGroupMember,
)
from app.schemas.workbench import (
    WorkbenchGroupCandidate,
    WorkbenchGroupCreate,
    WorkbenchGroupItem,
    WorkbenchGroupMember,
    WorkbenchGroupsResponse,
    WorkbenchGroupUpdate,
)
from app.services.audit import write_audit
from app.services.auth import CurrentUser
from app.services.orders.queries import sales_options_statement

CODE_GROUP_NOT_FOUND = 40431
CODE_GROUP_INPUT_INVALID = 42201
CODE_GROUP_CONFLICT = 40931
MSG_GROUP_NOT_FOUND = "分组不存在"
MSG_GROUP_NAME_EXISTS = "分组名称已存在"
MSG_GROUP_MEMBERS_INVALID = "成员不存在、已停用或无报单权限"
MSG_GROUP_CONFLICT = "分组数据已变化，请刷新后重试"
_DB_ID_MAX = 2_147_483_647
_GROUP_WRITE_LOCK_KEY = 202612190031


def _lock_group_writes(db: Session) -> None:
    """事务级 advisory lock：串行化分组重名检查、sort_order 递增与成员移动。"""
    db.execute(
        text("SELECT pg_advisory_xact_lock(CAST(:key AS bigint))"),
        {"key": _GROUP_WRITE_LOCK_KEY},
    )


def _group_or_404(
    db: Session, group_id: int, *, for_update: bool = False
) -> WorkbenchReporterGroup:
    if not 1 <= group_id <= _DB_ID_MAX:
        raise AppError(MSG_GROUP_NOT_FOUND, code=CODE_GROUP_NOT_FOUND, status_code=404)
    stmt = select(WorkbenchReporterGroup).where(WorkbenchReporterGroup.id == group_id)
    if for_update:
        stmt = stmt.with_for_update()
    group = db.scalar(stmt)
    if group is None:
        raise AppError(MSG_GROUP_NOT_FOUND, code=CODE_GROUP_NOT_FOUND, status_code=404)
    return group


def _candidate_ids(db: Session) -> set[int]:
    return {row[0] for row in db.execute(sales_options_statement()).all()}


def _validate_members(db: Session, member_ids: list[int]) -> None:
    if not member_ids:
        return
    candidates = _candidate_ids(db)
    if any(member_id not in candidates for member_id in member_ids):
        raise AppError(
            MSG_GROUP_MEMBERS_INVALID,
            code=CODE_GROUP_INPUT_INVALID,
            status_code=422,
            field_errors={"member_ids": MSG_GROUP_MEMBERS_INVALID},
        )


def _ensure_name_unique(db: Session, name: str, exclude_id: int | None) -> None:
    stmt = select(WorkbenchReporterGroup.id).where(WorkbenchReporterGroup.name == name)
    if exclude_id is not None:
        stmt = stmt.where(WorkbenchReporterGroup.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise AppError(
            MSG_GROUP_NAME_EXISTS,
            code=CODE_GROUP_INPUT_INVALID,
            status_code=422,
            field_errors={"name": MSG_GROUP_NAME_EXISTS},
        )


def _member_ids_of_group(db: Session, group_id: int) -> list[int]:
    return sorted(
        db.scalars(
            select(WorkbenchReporterGroupMember.user_id).where(
                WorkbenchReporterGroupMember.group_id == group_id
            )
        )
    )


def _replace_members(db: Session, group_id: int, member_ids: list[int]) -> None:
    """整体替换该组成员；新成员先从原组移除，保证一人最多一组。"""
    db.execute(
        delete(WorkbenchReporterGroupMember).where(
            WorkbenchReporterGroupMember.group_id == group_id
        )
    )
    if member_ids:
        db.execute(
            delete(WorkbenchReporterGroupMember).where(
                WorkbenchReporterGroupMember.user_id.in_(member_ids)
            )
        )
        for member_id in member_ids:
            db.add(WorkbenchReporterGroupMember(user_id=member_id, group_id=group_id))


def _snapshot(name: str, member_ids: list[int]) -> dict[str, Any]:
    return {"name": name, "member_ids": sorted(member_ids)}


def _write_group_audit(
    db: Session,
    request: Request,
    current: CurrentUser,
    *,
    action_code: str,
    group_id: int,
    name: str,
    summary: str,
    before: dict[str, Any] | None,
    after: dict[str, Any] | None,
) -> None:
    write_audit(
        db,
        actor=current,  # type: ignore[arg-type]
        module=None,
        action_code=action_code,
        result="success",
        request=request,
        object_type="workbench_reporter_group",
        object_id=str(group_id),
        object_name=name,
        detail_summary=summary,
        before_json=before,
        after_json=after,
    )


def _commit_group_write(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        detail = str(getattr(exc, "orig", exc))
        if "uq_workbench_reporter_groups_name" in detail:
            raise AppError(
                MSG_GROUP_NAME_EXISTS,
                code=CODE_GROUP_INPUT_INVALID,
                status_code=422,
                field_errors={"name": MSG_GROUP_NAME_EXISTS},
            ) from None
        raise AppError(
            MSG_GROUP_CONFLICT,
            code=CODE_GROUP_CONFLICT,
            status_code=409,
        ) from None


def get_groups(db: Session) -> WorkbenchGroupsResponse:
    groups = list(
        db.scalars(
            select(WorkbenchReporterGroup).order_by(
                WorkbenchReporterGroup.sort_order, WorkbenchReporterGroup.id
            )
        )
    )
    group_map = {group.id: group for group in groups}
    member_rows = list(db.scalars(select(WorkbenchReporterGroupMember)))
    membership = {row.user_id: row.group_id for row in member_rows if row.group_id in group_map}
    candidate_rows = [
        (row[0], row[1])
        for row in db.execute(sales_options_statement().order_by(User.name, User.id)).all()
    ]
    needed_user_ids = {row.user_id for row in member_rows}
    user_names: dict[int, str] = {user_id: name for user_id, name in candidate_rows}
    missing_ids = needed_user_ids - set(user_names)
    if missing_ids:
        for user_id, name in db.execute(
            select(User.id, User.name).where(User.id.in_(missing_ids))
        ).all():
            user_names[user_id] = name

    members_by_group: dict[int, list[tuple[str, int]]] = {}
    for row in member_rows:
        if row.group_id not in group_map:
            continue
        name = user_names.get(row.user_id, "未知用户")
        members_by_group.setdefault(row.group_id, []).append((name, row.user_id))

    group_items: list[WorkbenchGroupItem] = []
    for group in groups:
        member_items = sorted(
            members_by_group.get(group.id, []), key=lambda item: (item[0], item[1])
        )
        group_items.append(
            WorkbenchGroupItem(
                id=group.id,
                name=group.name,
                sort_order=group.sort_order,
                members=[
                    WorkbenchGroupMember(id=user_id, name=name) for name, user_id in member_items
                ],
            )
        )

    candidates = [
        WorkbenchGroupCandidate(
            id=user_id,
            name=name,
            group_id=membership.get(user_id),
            group_name=(group_map[membership[user_id]].name if user_id in membership else None),
        )
        for user_id, name in candidate_rows
    ]
    return WorkbenchGroupsResponse(groups=group_items, candidates=candidates)


def create_group(
    db: Session,
    current: CurrentUser,
    request: Request,
    payload: WorkbenchGroupCreate,
) -> WorkbenchGroupsResponse:
    _lock_group_writes(db)
    _ensure_name_unique(db, payload.name, None)
    _validate_members(db, payload.member_ids)
    max_sort_order = db.scalar(select(func.max(WorkbenchReporterGroup.sort_order))) or 0
    group = WorkbenchReporterGroup(
        name=payload.name,
        sort_order=max_sort_order + 1,
        updated_by_id=current.id,
        updated_by_name=current.name,
    )
    db.add(group)
    db.flush()
    _replace_members(db, group.id, payload.member_ids)
    _write_group_audit(
        db,
        request,
        current,
        action_code="workbench.group.create",
        group_id=group.id,
        name=group.name,
        summary=f"创建报单人分组：{group.name}",
        before=None,
        after=_snapshot(payload.name, payload.member_ids),
    )
    _commit_group_write(db)
    return get_groups(db)


def update_group(
    db: Session,
    current: CurrentUser,
    request: Request,
    group_id: int,
    payload: WorkbenchGroupUpdate,
) -> WorkbenchGroupsResponse:
    _lock_group_writes(db)
    group = _group_or_404(db, group_id, for_update=True)
    _ensure_name_unique(db, payload.name, group.id)
    _validate_members(db, payload.member_ids)
    before = _snapshot(group.name, _member_ids_of_group(db, group.id))
    group.name = payload.name
    group.updated_by_id = current.id
    group.updated_by_name = current.name
    _replace_members(db, group.id, payload.member_ids)
    _write_group_audit(
        db,
        request,
        current,
        action_code="workbench.group.update",
        group_id=group.id,
        name=group.name,
        summary=f"编辑报单人分组：{group.name}",
        before=before,
        after=_snapshot(payload.name, payload.member_ids),
    )
    _commit_group_write(db)
    return get_groups(db)


def delete_group(
    db: Session,
    current: CurrentUser,
    request: Request,
    group_id: int,
) -> WorkbenchGroupsResponse:
    _lock_group_writes(db)
    group = _group_or_404(db, group_id, for_update=True)
    saved_id = group.id
    saved_name = group.name
    before = _snapshot(saved_name, _member_ids_of_group(db, saved_id))
    db.execute(
        delete(WorkbenchReporterGroupMember).where(
            WorkbenchReporterGroupMember.group_id == saved_id
        )
    )
    db.delete(group)
    _write_group_audit(
        db,
        request,
        current,
        action_code="workbench.group.delete",
        group_id=saved_id,
        name=saved_name,
        summary=f"删除报单人分组：{saved_name}",
        before=before,
        after=None,
    )
    _commit_group_write(db)
    return get_groups(db)
