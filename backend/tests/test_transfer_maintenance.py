"""026 过户资料维护接口测试：状态三档、保存/清空、日期边界、单文件位守卫、
阶段与权限、幂等与并发、事件与审计、不阻塞放款登记与完结。

测试数据全部为虚构客户与机构（复用 test_orders 的假数据夹具），禁止真实 PII。
"""

# ruff: noqa: F811

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from test_orders import (  # noqa: F401  # 复用既有订单夹具与构造器
    ORDERS,
    ORIGIN,
    _approved_order,
    _create_order,
    _disbursed_order,
    _dispatch,
    _login,
    _signed_order,
    order_env,
)

from app.core.config import settings
from app.models import (
    AuditLog,
    OrderAttachment,
    OrderEvent,
    OrderTransferMaintenance,
    RolePermission,
)
from app.services.banks.common import today_shanghai

TRANSFER = "/transfer-maintenance"
PNG = b"\x89PNG\r\n\x1a\n" + b"fake-png-body" * 4


def _put(client, order_id: int, group: str, payload: dict):
    return client.put(f"{ORDERS}/{order_id}{TRANSFER}/{group}", json=payload, headers=ORIGIN)


def _detail(client, order_id: int) -> dict:
    response = client.get(f"{ORDERS}/{order_id}", headers=ORIGIN)
    assert response.status_code == 200, response.text
    return response.json()


def _upload(
    client,
    order_id: int,
    stage: str,
    category: str,
    name: str = "过户资料.png",
    data: bytes = PNG,
):
    return client.post(
        f"{ORDERS}/{order_id}/attachments",
        files={"file": (name, data, "image/png")},
        data={"stage": stage, "category": category},
        headers=ORIGIN,
    )


def _groups(detail: dict) -> dict[str, dict]:
    maintenance = detail["transfer_maintenance"]
    assert maintenance is not None
    return {group["key"]: group for group in maintenance["groups"]}


@pytest.fixture(autouse=True)
def _attachment_dir(tmp_path, monkeypatch):
    """附件落临时目录，避免写入开发目录。"""
    monkeypatch.setattr(settings, "order_attachment_dir", str(tmp_path / "attachments"))


def test_detail_returns_three_none_groups_without_row(client, order_env):
    """未创建维护行时详情也返回三组 none；列表不返回该字段（026 §5.3.1）。"""
    order = _signed_order(client, order_env)
    detail = _detail(client, order["id"])
    maintenance = detail["transfer_maintenance"]
    assert maintenance["maintained_count"] == 0
    assert [group["key"] for group in maintenance["groups"]] == [
        "transfer",
        "certificate",
        "release",
    ]
    assert [group["name"] for group in maintenance["groups"]] == [
        "过户信息",
        "新产证信息",
        "撤押信息",
    ]
    for group in maintenance["groups"]:
        assert group["state"] == "none"
        assert group["date"] is None
        assert group["saved_at"] is None
        assert group["saved_by_name"] is None
    assert set(_groups(detail)["transfer"]["slots"]) == {"receipt"}
    assert set(_groups(detail)["certificate"]["slots"]) == {
        "new_property",
        "property_survey",
        "mortgage_certificate",
    }
    assert set(_groups(detail)["release"]["slots"]) == {"release_property_survey"}
    assert all(
        attachment is None
        for group in maintenance["groups"]
        for attachment in group["slots"].values()
    )

    listed = client.get(f"{ORDERS}?page_size=100", headers=ORIGIN)
    assert listed.status_code == 200, listed.text
    item = next(item for item in listed.json()["items"] if item["id"] == order["id"])
    assert item["transfer_maintenance"] is None


def test_save_group_dates_persist_and_clear(client, order_env):
    """保存写入日期 + 维护人/时间；重复保存幂等；清空只回退状态、保留维护记录。"""
    db: Session = order_env["db"]
    order = _signed_order(client, order_env)

    saved = _put(client, order["id"], "transfer", {"date": today_shanghai().isoformat()})
    assert saved.status_code == 200, saved.text
    body = saved.json()
    group = next(item for item in body["groups"] if item["key"] == "transfer")
    assert group["date"] == today_shanghai().isoformat()
    assert group["saved_by_name"] == "陈知行"
    assert group["saved_at"].startswith(today_shanghai().isoformat())
    assert group["state"] == "partial"
    assert body["maintained_count"] == 0

    row = db.scalar(
        select(OrderTransferMaintenance).where(OrderTransferMaintenance.order_id == order["id"])
    )
    assert row is not None
    assert row.transfer_date == today_shanghai()
    assert row.transfer_saved_by_id == 1
    assert row.transfer_saved_by_name == "陈知行"
    assert row.transfer_saved_at is not None

    # 覆盖式幂等：同值重复提交仍 200，维护行唯一，saved_at 更新。
    first_saved_at = row.transfer_saved_at
    repeated = _put(client, order["id"], "transfer", {"date": today_shanghai().isoformat()})
    assert repeated.status_code == 200, repeated.text
    db.expire_all()
    rows = db.scalars(
        select(OrderTransferMaintenance).where(OrderTransferMaintenance.order_id == order["id"])
    ).all()
    assert len(rows) == 1
    assert rows[0].transfer_saved_at >= first_saved_at

    # 组间独立：保存新产证组不影响过户组。
    cert = _put(
        client,
        order["id"],
        "certificate",
        {"date": (today_shanghai() - timedelta(days=1)).isoformat()},
    )
    assert cert.status_code == 200, cert.text
    groups = {item["key"]: item for item in cert.json()["groups"]}
    assert groups["transfer"]["date"] == today_shanghai().isoformat()
    assert groups["certificate"]["date"] == (today_shanghai() - timedelta(days=1)).isoformat()

    # 清空日期：state 回退为 none，saved_at/saved_by_name 保留。
    cleared = _put(client, order["id"], "certificate", {"date": None})
    assert cleared.status_code == 200, cleared.text
    cleared_group = next(item for item in cleared.json()["groups"] if item["key"] == "certificate")
    assert cleared_group["date"] is None
    assert cleared_group["state"] == "none"
    assert cleared_group["saved_at"] is not None
    assert cleared_group["saved_by_name"] == "陈知行"

    persisted = _detail(client, order["id"])
    assert _groups(persisted)["transfer"]["date"] == today_shanghai().isoformat()
    assert _groups(persisted)["certificate"]["date"] is None


def test_save_date_boundaries_and_bad_group(client, order_env):
    """日期边界 2000-01-01 ~ today_shanghai()；非法分组 42244；订单不存在 40420。"""
    order = _signed_order(client, order_env)

    tomorrow = _put(
        client,
        order["id"],
        "transfer",
        {"date": (today_shanghai() + timedelta(days=1)).isoformat()},
    )
    assert tomorrow.status_code == 422
    assert tomorrow.json()["code"] == 42245
    assert tomorrow.json()["fieldErrors"]["date"] == "日期需在 2000-01-01 至今天之间"

    too_early = _put(client, order["id"], "transfer", {"date": "1999-12-31"})
    assert too_early.status_code == 422
    assert too_early.json()["code"] == 42245
    assert too_early.json()["fieldErrors"]["date"]

    lower_bound = _put(client, order["id"], "release", {"date": "2000-01-01"})
    assert lower_bound.status_code == 200, lower_bound.text

    # 格式非法由 Pydantic 兜底 → 42201（中文 message + fieldErrors.date，满足 BE-05）；
    # 范围越界才是 42245。见 026 §5.3.5。
    bad_format = _put(client, order["id"], "transfer", {"date": "2026/12/01"})
    assert bad_format.status_code == 422
    assert bad_format.json()["code"] == 42201
    assert bad_format.json()["message"] == "日期或时间格式不正确"
    assert bad_format.json()["fieldErrors"]["date"] == "日期或时间格式不正确"

    # 请求体缺省 date 按覆盖式 PUT 语义清空（026 §5.3.2），不是部分更新。
    assert _put(client, order["id"], "transfer", {"date": "2000-01-02"}).status_code == 200
    cleared = _put(client, order["id"], "transfer", {})
    assert cleared.status_code == 200, cleared.text
    assert _groups(_detail(client, order["id"]))["transfer"]["date"] is None

    bad_group = _put(client, order["id"], "cargo", {"date": today_shanghai().isoformat()})
    assert bad_group.status_code == 422
    assert bad_group.json()["code"] == 42244
    assert bad_group.json()["message"] == "维护分组不合法"

    missing = _put(client, 999999, "transfer", {"date": today_shanghai().isoformat()})
    assert missing.status_code == 404
    assert missing.json()["code"] == 40420


def test_state_three_tiers_and_group_independence(client, order_env):
    """done = 日期 + 该组至少一份材料；partial 只其一；none 全空（§4.2）。"""
    order = _signed_order(client, order_env)

    # 仅有材料、无日期 → 待补齐。
    uploaded = _upload(client, order["id"], "disbursed", "receipt")
    assert uploaded.status_code == 201, uploaded.text
    group = _groups(_detail(client, order["id"]))["transfer"]
    assert group["state"] == "partial"
    assert group["slots"]["receipt"]["category"] == "receipt"
    assert group["slots"]["receipt"]["download_url"].endswith(f"/{group['slots']['receipt']['id']}")

    # 日期 + 材料 → 已维护，计数 1/3。
    saved = _put(client, order["id"], "transfer", {"date": today_shanghai().isoformat()})
    assert saved.status_code == 200, saved.text
    assert saved.json()["maintained_count"] == 1
    assert _groups(_detail(client, order["id"]))["transfer"]["state"] == "done"

    # 新产证组：任一材料 + 日期即 done，不要求三份齐全（Q5=A）。
    assert _upload(client, order["id"], "disbursed", "property_survey").status_code == 201
    assert (
        _put(client, order["id"], "certificate", {"date": today_shanghai().isoformat()}).status_code
        == 200
    )
    detail = _detail(client, order["id"])
    assert _groups(detail)["certificate"]["state"] == "done"
    assert detail["transfer_maintenance"]["maintained_count"] == 2
    assert _groups(detail)["release"]["state"] == "none"

    # 撤押组：新分类 release_property_survey 可上传，日期后 done，计数 3/3。
    assert _upload(client, order["id"], "disbursed", "release_property_survey").status_code == 201
    assert (
        _put(client, order["id"], "release", {"date": today_shanghai().isoformat()}).status_code
        == 200
    )
    detail = _detail(client, order["id"])
    assert detail["transfer_maintenance"]["maintained_count"] == 3

    # 移除该组最后一份材料：状态回退为待补齐，日期保留、计数回 2/3。
    attachment_id = _groups(detail)["certificate"]["slots"]["property_survey"]["id"]
    removed = client.delete(f"{ORDERS}/{order['id']}/attachments/{attachment_id}", headers=ORIGIN)
    assert removed.status_code == 204, removed.text
    detail = _detail(client, order["id"])
    certificate = _groups(detail)["certificate"]
    assert certificate["state"] == "partial"
    assert certificate["slots"]["property_survey"] is None
    assert detail["transfer_maintenance"]["maintained_count"] == 2


def test_slot_returns_latest_historical_attachment(client, order_env):
    """同分类历史多条时只展示 uploaded_at 最新一条，不迁移旧数据。"""
    db: Session = order_env["db"]
    order = _signed_order(client, order_env)
    uploaded = _upload(client, order["id"], "disbursed", "receipt")
    assert uploaded.status_code == 201, uploaded.text

    db.add(
        OrderAttachment(
            order_id=order["id"],
            attachment_stage="disbursed",
            category="receipt",
            original_name="历史收件收据.png",
            stored_path="historical/receipt.png",
            attachment_storage="local",
            content_type="image/png",
            size_bytes=len(PNG),
            uploaded_at=datetime(2020, 1, 1, tzinfo=UTC),
        )
    )
    db.commit()

    slot = _groups(_detail(client, order["id"]))["transfer"]["slots"]["receipt"]
    assert slot["id"] == uploaded.json()["id"]


def test_single_slot_guard_409_and_other_categories_unaffected(client, order_env):
    """五类资料位各一份：放款阶段重复上传 409/42246；其它分类仍可多份。"""
    order = _disbursed_order(client, order_env)

    first = _upload(client, order["id"], "disbursed", "release_property_survey")
    assert first.status_code == 201, first.text
    duplicated = _upload(client, order["id"], "disbursed", "release_property_survey")
    assert duplicated.status_code == 409
    body = duplicated.json()
    assert body["code"] == 42246
    assert body["message"] == "该资料位已有文件，请先移除后再上传"
    assert body["fieldErrors"]["file"]

    # 移除后可重新上传。
    assert client.delete(first.json()["download_url"], headers=ORIGIN).status_code == 204
    assert _upload(client, order["id"], "disbursed", "release_property_survey").status_code == 201

    assert _upload(client, order["id"], "disbursed", "other").status_code == 201
    assert _upload(client, order["id"], "disbursed", "other").status_code == 201

    # 既有非放款阶段分类不受单文件位守卫影响。
    dispatch_order = _create_order(client)
    _dispatch(client, dispatch_order["id"], order_env)
    assert _upload(client, dispatch_order["id"], "dispatch", "property_survey").status_code == 201
    assert _upload(client, dispatch_order["id"], "dispatch", "property_survey").status_code == 201


def test_disbursed_delete_limited_to_disbursed_stage(client, order_env):
    """026：放款后只放开「放款阶段资料」移除，报单/签单/审批资料仍锁定（不扩大既有保护）。"""
    order = _disbursed_order(client, order_env)

    historical = _upload(client, order["id"], "sign", "contract", name="买卖合同.png")
    assert historical.status_code == 201, historical.text
    blocked = client.delete(historical.json()["download_url"], headers=ORIGIN)
    assert blocked.status_code == 409
    assert blocked.json()["code"] == 40930
    assert blocked.json()["message"] == "已放款订单只能移除放款阶段资料"

    current = _upload(client, order["id"], "disbursed", "receipt")
    assert current.status_code == 201, current.text
    assert client.delete(current.json()["download_url"], headers=ORIGIN).status_code == 204


def test_stage_and_permission_guards(client, order_env, tmp_path):
    """阶段：dispatch 409/40930；done、cancelled 409/40930；缺权限 403/40301。"""
    db: Session = order_env["db"]

    dispatch_order = _create_order(client)
    _dispatch(client, dispatch_order["id"], order_env)
    blocked = _put(client, dispatch_order["id"], "transfer", {"date": today_shanghai().isoformat()})
    assert blocked.status_code == 409
    assert blocked.json()["code"] == 40930
    assert blocked.json()["message"] == "当前订单阶段不能维护过户资料"

    # 放款页阶段（approval）允许维护。
    approval_order = _signed_order(client, order_env)
    assert (
        _put(
            client, approval_order["id"], "transfer", {"date": today_shanghai().isoformat()}
        ).status_code
        == 200
    )

    # 放款（disbursed）后仍可维护；完结后只读。
    disbursed = _disbursed_order(client, order_env)
    assert (
        _put(client, disbursed["id"], "release", {"date": today_shanghai().isoformat()}).status_code
        == 200
    )
    kept = _upload(client, disbursed["id"], "disbursed", "new_property")
    assert kept.status_code == 201, kept.text
    completed = client.post(f"{ORDERS}/{disbursed['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text
    done_blocked = _put(client, disbursed["id"], "transfer", {"date": today_shanghai().isoformat()})
    assert done_blocked.status_code == 409
    assert done_blocked.json()["code"] == 40930
    done_delete = client.delete(kept.json()["download_url"], headers=ORIGIN)
    assert done_delete.status_code == 409
    assert done_delete.json()["code"] == 40930
    assert done_delete.json()["message"] == "已完结/已取消订单不能删除附件"

    # 已取消订单只读。
    cancelled = _create_order(client)
    cancelled_response = client.post(
        f"{ORDERS}/{cancelled['id']}/cancel",
        json={"reason": "测试取消过户"},
        headers=ORIGIN,
    )
    assert cancelled_response.status_code == 200, cancelled_response.text
    cancelled_blocked = _put(
        client, cancelled["id"], "transfer", {"date": today_shanghai().isoformat()}
    )
    assert cancelled_blocked.status_code == 409
    assert cancelled_blocked.json()["code"] == 40930

    # 缺 order.case.update：直连接口 403/40301。
    db.execute(
        delete(RolePermission).where(
            RolePermission.role_id == 1,
            RolePermission.permission_key == "order.case.update",
        )
    )
    db.commit()
    _login(client)
    forbidden = _put(
        client, approval_order["id"], "transfer", {"date": today_shanghai().isoformat()}
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == 40301


def test_events_and_audit_recorded(client, order_env):
    """保存写 transfer_maintenance_saved 事件 + order.transfer_maintenance.update 审计。"""
    db: Session = order_env["db"]
    order = _signed_order(client, order_env)
    assert (
        _put(client, order["id"], "transfer", {"date": today_shanghai().isoformat()}).status_code
        == 200
    )

    db.expire_all()
    event = db.scalar(
        select(OrderEvent).where(
            OrderEvent.order_id == order["id"],
            OrderEvent.event_type == "transfer_maintenance_saved",
        )
    )
    assert event is not None
    assert event.title == "过户资料维护"
    assert event.description == "过户资料维护 · 过户信息已保存"
    assert event.actor_id == 1
    assert event.actor_name == "陈知行"

    audit = db.scalar(
        select(AuditLog).where(
            AuditLog.action_code == "order.transfer_maintenance.update",
            AuditLog.object_id == str(order["id"]),
        )
    )
    assert audit is not None
    assert audit.before_json == {"group": "transfer", "date": None}
    assert audit.after_json["group"] == "transfer"
    assert audit.after_json["date"] == today_shanghai().isoformat()
    assert audit.after_json["saved_by_name"] == "陈知行"
    assert audit.after_json["saved_at"]


def test_maintenance_does_not_block_disbursement_or_completion(client, order_env):
    """维护信息不参与放款登记与归档：空维护也能放款；放款后仍可补并完结（§7）。"""
    db: Session = order_env["db"]
    order = _approved_order(client, order_env)

    confirmed = client.post(
        f"{ORDERS}/{order['id']}/business-confirm",
        json={"result": "confirmed"},
        headers=ORIGIN,
    )
    assert confirmed.status_code == 200, confirmed.text
    disbursed = client.post(
        f"{ORDERS}/{order['id']}/disbursement",
        json={
            "disbursement_date": today_shanghai().isoformat(),
            "disbursement_amount": "2000000.00",
            "amount_consistent": True,
        },
        headers=ORIGIN,
    )
    assert disbursed.status_code == 200, disbursed.text
    assert disbursed.json()["stage"] == "disbursed"

    # 放款登记不读/不写维护表。
    db.expire_all()
    assert (
        db.scalar(
            select(func.count(OrderTransferMaintenance.id)).where(
                OrderTransferMaintenance.order_id == order["id"]
            )
        )
        == 0
    )

    # 放款后补撤押信息：保存、上传、移除均可用，阶段仍为 disbursed。
    assert (
        _put(client, order["id"], "release", {"date": today_shanghai().isoformat()}).status_code
        == 200
    )
    uploaded = _upload(client, order["id"], "disbursed", "release_property_survey")
    assert uploaded.status_code == 201, uploaded.text
    assert _groups(_detail(client, order["id"]))["release"]["state"] == "done"
    assert client.delete(uploaded.json()["download_url"], headers=ORIGIN).status_code == 204
    assert _detail(client, order["id"])["stage"] == "disbursed"

    # 维护状态为待补齐也不阻塞完结；完结后详情仍展示维护信息。
    completed = client.post(f"{ORDERS}/{order['id']}/complete", headers=ORIGIN)
    assert completed.status_code == 200, completed.text
    archived = _detail(client, order["id"])
    assert archived["transfer_maintenance"] is not None
    assert len(archived["transfer_maintenance"]["groups"]) == 3
    assert _groups(archived)["release"]["date"] == today_shanghai().isoformat()


def test_single_row_unique_constraint_and_concurrent_saves(client, order_env):
    """order_id 唯一约束兜底；并发保存不同组都成功且只落一行。"""
    from concurrent.futures import ThreadPoolExecutor

    db: Session = order_env["db"]
    order = _signed_order(client, order_env)

    def save(group: str):
        return _put(client, order["id"], group, {"date": today_shanghai().isoformat()})

    with ThreadPoolExecutor(max_workers=2) as pool:
        transfer, certificate = pool.map(save, ("transfer", "certificate"))

    assert transfer.status_code == 200, transfer.text
    assert certificate.status_code == 200, certificate.text
    db.expire_all()
    rows = db.scalars(
        select(OrderTransferMaintenance).where(OrderTransferMaintenance.order_id == order["id"])
    ).all()
    assert len(rows) == 1
    assert rows[0].transfer_date == today_shanghai()
    assert rows[0].cert_date == today_shanghai()

    duplicate = OrderTransferMaintenance(order_id=order["id"])
    db.add(duplicate)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()
