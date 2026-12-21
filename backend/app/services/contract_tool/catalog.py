"""合同工具文件目录静态配置（060 §4.2，唯一来源）：纯数据 + 只读函数。

资源目录随 backend 发布，路径基于本文件定位，不依赖进程工作目录。
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

RESOURCE_DIR = Path(__file__).resolve().parents[2] / "resources" / "contract_tool" / "files"

CONTENT_TYPES: dict[str, str] = {
    "DOC": "application/msword",
    "DOCX": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "XLSX": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "PDF": "application/pdf",
    "JPG": "image/jpeg",
}


@dataclass(frozen=True, slots=True)
class ContractToolFileSpec:
    id: str
    name: str
    stored_name: str | None
    download_name: str
    ext: str
    enabled: bool = True


@dataclass(frozen=True, slots=True)
class ContractToolGroupSpec:
    id: str
    title: str
    description: str
    items: tuple[ContractToolFileSpec, ...]


FILE_GROUPS: tuple[ContractToolGroupSpec, ...] = (
    ContractToolGroupSpec(
        id="clauses",
        title="签约条款及模板",
        description="主合同、补充协议与各门店签约模板",
        items=(
            ContractToolFileSpec(
                "A1", "间客主条款", "A1.docx", "间客签约条款2019版【定稿】.docx", "DOCX"
            ),
            ContractToolFileSpec("A2", "做低协议", "A2.docx", "做低补充条款.docx", "DOCX"),
            ContractToolFileSpec(
                "A3", "做高协议", "A3.docx", "做高协议不动产买卖合同之补充协议.docx", "DOCX"
            ),
            ContractToolFileSpec("A4", "网签合同空白模板", "A4.doc", "网签合同空白版.doc", "DOC"),
            ContractToolFileSpec("A5", "非居签约主条款", "A5.doc", "非居补充条款.doc", "DOC"),
            ContractToolFileSpec("A6", "动迁线下合同", "A6.docx", "动迁房模板.docx", "DOCX"),
            ContractToolFileSpec("A7", "车位合同", "A7.doc", "车位补充条款.doc", "DOC"),
            ContractToolFileSpec(
                "A8",
                "佳歆【谢守琴】签约款模板",
                "A8.doc",
                "光新路佳歆地产合同样张模板.doc",
                "DOC",
            ),
            ContractToolFileSpec(
                "A9",
                "周浦印象生活广场签约所有版本",
                "A9.doc",
                "周浦印象生活广场签约所有版本.doc",
                "DOC",
            ),
            ContractToolFileSpec("A10", "麦横签约模板", "A10.docx", "麦横线下版合同.docx", "DOCX"),
            ContractToolFileSpec(
                "A11", "宸乙签约模板", "A11.doc", "宸乙违约+补充+付款协议.doc", "DOC"
            ),
            ContractToolFileSpec(
                "A12",
                "房屋买卖合同条款【旭驰版】",
                "A12.doc",
                "房屋买卖合同条款【旭驰版】.doc",
                "DOC",
            ),
            ContractToolFileSpec(
                "A13",
                "瑞阳【刘总店】第九、十条 违约责任",
                "A13.doc",
                "瑞阳【刘总店】第九、十条 违约责任.doc",
                "DOC",
            ),
        ),
    ),
    ContractToolGroupSpec(
        id="forms",
        title="签约工具表单",
        description="案件跟踪、卷宗封面、身份核验与税费公示",
        items=(
            ContractToolFileSpec("B1", "案件跟踪卡", "B1.xlsx", "案件跟踪卡.xlsx", "XLSX"),
            ContractToolFileSpec("B2", "卷宗封面电子版", "B2.xlsx", "卷宗封面电子版.xlsx", "XLSX"),
            ContractToolFileSpec(
                "B3", "身份核验材料（鉴恪全套）", "B3.pdf", "身份核验材料（鉴恪全套）.pdf", "PDF"
            ),
            ContractToolFileSpec(
                "B4", "网签确认书（手拉手）", "B4.docx", "网签确认书（手拉手）.docx", "DOCX"
            ),
            ContractToolFileSpec(
                "B5",
                "居间方及合同方不一致确认书",
                "B5.docx",
                "居间方及合同方不一致确认书.docx",
                "DOCX",
            ),
            ContractToolFileSpec(
                "B6",
                "商用税费计算表",
                None,
                "商用税费计算表.xlsx",
                "XLSX",
                enabled=False,
            ),
            ContractToolFileSpec("B7", "住宅税费公示表", "B7.jpg", "住宅税费公示表.jpg", "JPG"),
            ContractToolFileSpec(
                "B8", "网签确认书【无居间】", "B8.docx", "网签确认书【无居间】.docx", "DOCX"
            ),
            ContractToolFileSpec(
                "B9", "网签服务确认书【鉴恪】", "B9.doc", "网签服务确认书【鉴恪】.doc", "DOC"
            ),
        ),
    ),
    ContractToolGroupSpec(
        id="common",
        title="常用文书",
        description="收据、承诺书、交接书、委托与解约协议",
        items=(
            ContractToolFileSpec("C1", "收款收据", "C1.doc", "收款收据.doc", "DOC"),
            ContractToolFileSpec("C2", "测试版承诺书", "C2.docx", "测试版承诺书.docx", "DOCX"),
            ContractToolFileSpec(
                "C3", "承诺书【出售方有代理人】", "C3.doc", "承诺书【出售方有代理人】.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C4", "承诺书【买售方有代理人】", "C4.doc", "承诺书【买售方有代理人】.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C5", "上海市居住房屋租赁合同", "C5.doc", "上海市居住房屋租赁合同.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C6", "承租人放弃优先购买切结书", "C6.doc", "承租人放弃优先购买切结书.doc", "DOC"
            ),
            ContractToolFileSpec("C7", "房屋家具清单", "C7.doc", "房屋家具清单.doc", "DOC"),
            ContractToolFileSpec("C8", "房屋交接书", "C8.doc", "房屋交接书.doc", "DOC"),
            ContractToolFileSpec(
                "C9",
                "配偶同意出售承诺书（到场版）",
                "C9.doc",
                "配偶同意出售承诺书（到场版）.doc",
                "DOC",
            ),
            ContractToolFileSpec(
                "C10",
                "配偶同意出售承诺（未到场）",
                "C10.doc",
                "配偶同意出售承诺（未到场）.doc",
                "DOC",
            ),
            ContractToolFileSpec("C11", "租约转让协议", "C11.doc", "租约转让协议.doc", "DOC"),
            ContractToolFileSpec("C12", "产证等材料收据", "C12.doc", "产证等材料收据.doc", "DOC"),
            ContractToolFileSpec("C13", "账号确认书", "C13.doc", "账号确认书.doc", "DOC"),
            ContractToolFileSpec(
                "C14", "公证委托【出售方】", "C14.docx", "公证委托【出售方】.docx", "DOCX"
            ),
            ContractToolFileSpec(
                "C15", "公证委托【购买方】", "C15.doc", "公证委托【购买方】.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C16", "中介方承担事宜承诺函", "C16.doc", "中介方承担事宜承诺函.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C17", "解约协议（买卖合意解除）", "C17.doc", "解约协议（买卖合意解除）.doc", "DOC"
            ),
            ContractToolFileSpec(
                "C18",
                "解约协议（居间合意解除）",
                "C18.docx",
                "解约协议（居间合意解除）.docx",
                "DOCX",
            ),
            ContractToolFileSpec(
                "C19", "未到场确认(上家)", "C19.doc", "未到场确认(上家).doc", "DOC"
            ),
            ContractToolFileSpec(
                "C20", "未到场确认(下家)", "C20.doc", "未到场确认(下家).doc", "DOC"
            ),
            ContractToolFileSpec("C21", "贷款承诺函", "C21.pdf", "贷款承诺函.pdf", "PDF"),
        ),
    ),
    ContractToolGroupSpec(
        id="trading",
        title="交易中心文书",
        description="拉产调、身份核验、住房情况与抵押借款",
        items=(
            ContractToolFileSpec("D1", "委托书（拉产调）", "D1.doc", "委托书（拉产调）.doc", "DOC"),
            ContractToolFileSpec(
                "D2", "委托书（身份核验）", "D2.doc", "委托书（身份核验）.doc", "DOC"
            ),
            ContractToolFileSpec(
                "D3", "家庭住房情况成员表", "D3.doc", "家庭住房情况成员表.doc", "DOC"
            ),
            ContractToolFileSpec(
                "D4", "房地产抵押借款合同", "D4.doc", "房地产抵押借款合同.doc", "DOC"
            ),
            ContractToolFileSpec("D5", "领证声明", "D5.pdf", "领证声明.pdf", "PDF"),
            ContractToolFileSpec("D6", "涉税表扫描件", "D6.pdf", "涉税表扫描件.pdf", "PDF"),
        ),
    ),
)

_FILES_BY_ID: dict[str, ContractToolFileSpec] = {
    spec.id: spec for group in FILE_GROUPS for spec in group.items
}


def get_file_spec(file_id: str) -> ContractToolFileSpec | None:
    """按目录 id 精确查找（区分大小写），未知值返回 None。"""
    return _FILES_BY_ID.get(file_id)
