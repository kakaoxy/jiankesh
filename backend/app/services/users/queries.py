"""用户列表 / 统计 / 详情查询。"""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.user import User
from app.schemas.user import PaginatedUsers, UserFilter, UserResponse, UserStats
from app.services.auth import CurrentUser
from app.services.users.common import (
    _apply_filters,
    _apply_scope_filter,
    _build_responses,
    _single_response,
    _user_or_404,
    department_subtree_ids,
)


def list_users(db: Session, current: CurrentUser, filters: UserFilter) -> PaginatedUsers:
    page_size = min(filters.page_size, 100)
    base = _apply_filters(select(User), filters)
    base = _apply_scope_filter(db, base, current.effective_scopes, current.department_id)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    page = filters.page
    users = list(
        db.scalars(
            base.order_by(User.created_at.desc(), User.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return PaginatedUsers(
        items=_build_responses(db, users, include_remark=True),
        total=total,
        page=page,
        page_size=page_size,
    )


def user_stats(db: Session, current: CurrentUser) -> UserStats:
    """全局统计，与筛选无关（§5.3）。"""
    rows = db.execute(
        _apply_scope_filter(
            db,
            select(User.status, func.count()).group_by(User.status),
            current.effective_scopes,
            current.department_id,
        )
    ).all()
    counts = {status: count for status, count in rows}
    return UserStats(
        total_users=sum(counts.values()),
        active_users=counts.get("active", 0),
        disabled_users=counts.get("disabled", 0),
        pending_users=counts.get("pending", 0),
    )


def get_user(db: Session, current: CurrentUser, user_id: int) -> UserResponse:
    user = _user_or_404(db, user_id)
    if "all" not in current.effective_scopes and "department" in current.effective_scopes:
        if user.department_id not in department_subtree_ids(db, current.department_id):
            raise AppError("无数据权限", code=40302, status_code=403)
    elif "all" not in current.effective_scopes and user.id != current.id:
        raise AppError("无数据权限", code=40302, status_code=403)
    return _single_response(db, user)
