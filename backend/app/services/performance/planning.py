"""绩效佣金只读接口视图：员工月度点数、订单结算、历史、待扣、核算与回款批。"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.schemas.performance import (
    PerformancePreviewGroup,
    PerformancePreviewPerson,
    PerformancePreviewResponse,
    PerformancePreviewTotals,
)
from app.services.performance.core import (
    CODE_PREVIEW_STALE,
    ROLE_LABELS,
    ROLE_ORDER,
    Derived,
    Entry,
    Plan,
    PlanLine,
    PlanPerson,
    load_derived,
    month_label,
)
from app.services.performance.queries import _bad_input, money

MSG_PREVIEW_STALE = "绩效数据已变化，请重新预览后再确认"


def _key_refers_to_known_order(data: Derived, key: str) -> bool:
    """判断 key 是否指向当前范围内的真实订单：用于区分“未知 key”与“已失效 key”。"""
    parts = key.split(":")
    if len(parts) != 3 or parts[2] not in ROLE_ORDER:
        return False
    try:
        order_id = int(parts[0])
        person_id = int(parts[1])
    except ValueError:
        return False
    return order_id > 0 and person_id > 0 and order_id in data.order_by_id


def build_plan(data: Derived, selected_keys: list[str]) -> Plan:
    if not selected_keys:
        raise _bad_input("请先选择待结算订单")
    if len(set(selected_keys)) != len(selected_keys):
        raise _bad_input("待结算订单选择包含重复项")
    for key in selected_keys:
        if key not in data.entries_by_key:
            if _key_refers_to_known_order(data, key):
                raise AppError(
                    MSG_PREVIEW_STALE,
                    code=CODE_PREVIEW_STALE,
                    status_code=409,
                )
            raise _bad_input("待结算订单选择包含未知项")
    selected_entry_by_key = {e.key: e for e in data.entries}
    selected: list[Entry] = []
    for key in selected_keys:
        entry = selected_entry_by_key.get(key)
        if entry is None or entry.ghost or entry.pending_cents <= 0 or entry.eligible_cents <= 0:
            raise AppError(
                MSG_PREVIEW_STALE,
                code=CODE_PREVIEW_STALE,
                status_code=409,
            )
        selected.append(entry)
    selected.sort(
        key=lambda e: (ROLE_ORDER.get(e.role, 9), e.month, e.person_id, e.order_id, e.key)
    )
    people_ids = {e.person_id for e in selected}
    lines: list[PlanLine] = []
    for e in selected:
        lines.append(
            PlanLine(
                key=e.key,
                order_id=e.order_id,
                month=e.month,
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,
                kind="adjust" if e.touched else "new",
                delta_cents=e.pending_cents,
                rate_label=e.rate_label,
                original_rate_label=e.original_rate_label,
                note=e.note,
            )
        )
    included = {e.key for e in selected}
    for e in data.entries:
        if (
            e.person_id not in people_ids
            or e.key in included
            or e.ghost
            or not e.touched
            or e.pending_cents <= 0
        ):
            continue
        lines.append(
            PlanLine(
                key=e.key,
                order_id=e.order_id,
                month=e.month,
                person_id=e.person_id,
                person_name=e.person_name,
                role=e.role,
                kind="adjust",
                delta_cents=e.pending_cents,
                rate_label=e.rate_label,
                original_rate_label=e.original_rate_label,
                note=e.note,
            )
        )
        included.add(e.key)

    group_map: dict[tuple[int, str, str, str, str], dict[str, Any]] = {}
    for line in lines:
        key = (line.person_id, line.month, line.role, line.rate_label, line.kind)
        if key not in group_map:
            group_map[key] = {
                "person_id": line.person_id,
                "person_name": line.person_name,
                "role": line.role,
                "role_label": ROLE_LABELS.get(line.role, line.role),
                "month": line.month,
                "month_label": month_label(line.month),
                "kind": line.kind,
                "kind_label": "回调补差" if line.kind == "adjust" else "本次新增",
                "rate_label": line.rate_label,
                "count": 0,
                "delta_cents": 0,
            }
        group_map[key]["count"] += 1
        group_map[key]["delta_cents"] += line.delta_cents
    group_dicts = list(group_map.values())
    group_dicts.sort(key=lambda g: (g["person_id"], g["month"], g["role"], g["kind"]))

    person_map: dict[int, dict[str, Any]] = {}
    for line in lines:
        item = person_map.setdefault(
            line.person_id,
            {"person_id": line.person_id, "person_name": line.person_name, "delta_cents": 0},
        )
        item["delta_cents"] += line.delta_cents
    people: list[PlanPerson] = []
    for item in person_map.values():
        debt = data.accounts.get(item["person_id"], 0)
        delta = item["delta_cents"]
        withheld = min(max(0, delta), max(0, debt))
        people.append(
            PlanPerson(
                person_id=item["person_id"],
                person_name=item["person_name"],
                delta_cents=delta,
                debt_before_cents=max(0, debt),
                withheld_cents=withheld,
                paid_cents=delta - withheld,
            )
        )
    people.sort(key=lambda p: (-p.paid_cents, -p.delta_cents, p.person_id))
    total_delta = sum(p.delta_cents for p in people)
    total_withheld = sum(p.withheld_cents for p in people)
    total_paid = sum(p.paid_cents for p in people)
    material = {
        "selected": selected_keys,
        "lines": [
            {
                "key": line.key,
                "person_id": line.person_id,
                "month": line.month,
                "role": line.role,
                "kind": line.kind,
                "delta": line.delta_cents,
                "rate": line.rate_label,
            }
            for line in lines
        ],
        "people": [
            {
                "person_id": p.person_id,
                "delta": p.delta_cents,
                "debt": p.debt_before_cents,
                "withheld": p.withheld_cents,
                "paid": p.paid_cents,
            }
            for p in people
        ],
    }
    token = (
        "p1-"
        + hashlib.sha256(
            json.dumps(material, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode(
                "utf-8"
            )
        ).hexdigest()
    )
    return Plan(
        selected=selected,
        lines=lines,
        groups=group_dicts,
        people=people,
        total_delta_cents=total_delta,
        total_withheld_cents=total_withheld,
        total_paid_cents=total_paid,
        selected_count=len(selected),
        order_count=len({e.order_id for e in selected}),
        token=token,
    )


def preview_response(plan: Plan) -> PerformancePreviewResponse:
    return PerformancePreviewResponse(
        groups=[
            PerformancePreviewGroup(
                person_id=g["person_id"],
                person_name=g["person_name"],
                role=g["role"],
                role_label=g["role_label"],
                month=g["month"],
                month_label=g["month_label"],
                kind=g["kind"],
                kind_label=g["kind_label"],
                rate_label=g["rate_label"],
                count=g["count"],
                delta_amount=money(g["delta_cents"]),
            )
            for g in plan.groups
        ],
        people=[
            PerformancePreviewPerson(
                person_id=p.person_id,
                person_name=p.person_name,
                delta_amount=money(p.delta_cents),
                debt_before_amount=money(p.debt_before_cents),
                withheld_amount=money(p.withheld_cents),
                paid_amount=money(p.paid_cents),
            )
            for p in plan.people
        ],
        totals=PerformancePreviewTotals(
            delta_amount=money(plan.total_delta_cents),
            withheld_amount=money(plan.total_withheld_cents),
            paid_amount=money(plan.total_paid_cents),
        ),
        selected_count=plan.selected_count,
        order_count=plan.order_count,
        preview_token=plan.token,
    )


def get_preview(db: Session, selected_keys: list[str]) -> PerformancePreviewResponse:
    data = load_derived(db)
    return preview_response(build_plan(data, selected_keys))
