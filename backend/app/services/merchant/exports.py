"""商户门店 / 经纪人 CSV 导出（spec 003 §6.13）。"""

import csv
import io
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.core.csv import csv_cell
from app.schemas.merchant import MerchantAgentFilter, MerchantStoreFilter
from app.services.auth import CurrentUser
from app.services.merchant import queries

SHANGHAI = ZoneInfo("Asia/Shanghai")

STORE_STATUS_LABELS = {"active": "启用", "disabled": "停用"}


def _when(value: datetime | None) -> str:
    if value is None:
        return ""
    return value.astimezone(SHANGHAI).strftime("%Y-%m-%d %H:%M")


def _store_code(store_id: int) -> str:
    return f"MS-{store_id:04d}"


def export_stores(
    db: Session, current: CurrentUser, filters: MerchantStoreFilter
) -> tuple[str, int, str]:
    rows = queries.iter_stores(db, current, filters)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "门店编码",
            "门店名称",
            "所属销售",
            "所属公司",
            "区域",
            "商圈",
            "地址",
            "发票抬头",
            "经纪人（启用/总）",
            "状态",
            "备注",
            "更新时间",
        ]
    )
    for row in rows:
        writer.writerow(
            [
                csv_cell(_store_code(row.id)),
                csv_cell(row.name),
                csv_cell(row.owner_name),
                csv_cell(row.company or ""),
                csv_cell(row.district or ""),
                csv_cell(row.area or ""),
                csv_cell(row.address or ""),
                csv_cell(row.invoice_title or ""),
                csv_cell(f"{row.agent_active}/{row.agent_total}"),
                csv_cell(STORE_STATUS_LABELS.get(row.status, row.status)),
                csv_cell(row.remark or ""),
                _when(row.updated_at),
            ]
        )
    filename = f"merchant-stores-{datetime.now(SHANGHAI):%Y%m%d}.csv"
    return buffer.getvalue(), len(rows), filename


def export_agents(
    db: Session, current: CurrentUser, filters: MerchantAgentFilter
) -> tuple[str, int, str]:
    rows = queries.iter_agents(db, current, filters)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["姓名", "手机号", "门店", "所属销售", "状态", "备注", "更新时间"])
    for row in rows:
        writer.writerow(
            [
                csv_cell(row.name),
                csv_cell(row.phone or ""),
                csv_cell(row.store_name),
                csv_cell(row.owner_name),
                csv_cell(STORE_STATUS_LABELS.get(row.status, row.status)),
                csv_cell(row.remark or ""),
                _when(row.updated_at),
            ]
        )
    filename = f"merchant-agents-{datetime.now(SHANGHAI):%Y%m%d}.csv"
    return buffer.getvalue(), len(rows), filename
