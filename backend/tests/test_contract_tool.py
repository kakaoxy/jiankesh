"""合同工具文件目录与受控下载接口测试（060 §6、063 §5）：只读、静态资源、假数据。

063 起授权口径为「管理员恒可用 + 其余员工须持内置签约员角色」，故业务用例统一先授予
viewer 签约员角色；管理员豁免由 `test_auth_requires_contract_signer_role` 单独断言。
"""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import quote, unquote

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.business_permissions import CONTRACT_SIGNER_ROLE_CODE
from app.core.config import settings
from app.main import app
from app.models import AuditLog, Base, Role, RolePermission, User, UserRole
from app.services.contract_tool import catalog, queries

ORIGIN = {"origin": settings.app_origin}
LOGIN = "/api/v1/auth/login"
FILES = "/api/v1/contract-tool/files"
ADMIN_PASSWORD = "Admin@12345"
VIEWER_PASSWORD = "Viewer@12345"
ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "docs" / "To-do" / "contract-tool" / "files"
RESOURCE_DIR = ROOT / "backend" / "app" / "resources" / "contract_tool" / "files"
NOT_FOUND_CODE = 40432
NOT_FOUND_MESSAGE = "文件不存在或暂未提供"
EXPECTED_CONTENT_TYPES = {
    "DOC": "application/msword",
    "DOCX": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "XLSX": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "PDF": "application/pdf",
    "JPG": "image/jpeg",
}

# 060 §4.2 目录清单：每项 (id, 展示名称, stored_name, download_name, ext)；None 为禁用项。
_EXPECTED_GROUPS: tuple[
    tuple[str, str, str, tuple[tuple[str, str, str | None, str, str], ...]], ...
] = (
    (
        "clauses",
        "签约条款及模板",
        "主合同、补充协议与各门店签约模板",
        (
            ("A1", "间客主条款", "A1.docx", "间客签约条款2019版【定稿】.docx", "DOCX"),
            ("A2", "做低协议", "A2.docx", "做低补充条款.docx", "DOCX"),
            ("A3", "做高协议", "A3.docx", "做高协议不动产买卖合同之补充协议.docx", "DOCX"),
            ("A4", "网签合同空白模板", "A4.doc", "网签合同空白版.doc", "DOC"),
            ("A5", "非居签约主条款", "A5.doc", "非居补充条款.doc", "DOC"),
            ("A6", "动迁线下合同", "A6.docx", "动迁房模板.docx", "DOCX"),
            ("A7", "车位合同", "A7.doc", "车位补充条款.doc", "DOC"),
            ("A8", "佳歆【谢守琴】签约款模板", "A8.doc", "光新路佳歆地产合同样张模板.doc", "DOC"),
            (
                "A9",
                "周浦印象生活广场签约所有版本",
                "A9.doc",
                "周浦印象生活广场签约所有版本.doc",
                "DOC",
            ),
            ("A10", "麦横签约模板", "A10.docx", "麦横线下版合同.docx", "DOCX"),
            ("A11", "宸乙签约模板", "A11.doc", "宸乙违约+补充+付款协议.doc", "DOC"),
            (
                "A12",
                "房屋买卖合同条款【旭驰版】",
                "A12.doc",
                "房屋买卖合同条款【旭驰版】.doc",
                "DOC",
            ),
            (
                "A13",
                "瑞阳【刘总店】第九、十条 违约责任",
                "A13.doc",
                "瑞阳【刘总店】第九、十条 违约责任.doc",
                "DOC",
            ),
        ),
    ),
    (
        "forms",
        "签约工具表单",
        "案件跟踪、卷宗封面、身份核验与税费公示",
        (
            ("B1", "案件跟踪卡", "B1.xlsx", "案件跟踪卡.xlsx", "XLSX"),
            ("B2", "卷宗封面电子版", "B2.xlsx", "卷宗封面电子版.xlsx", "XLSX"),
            ("B3", "身份核验材料（鉴恪全套）", "B3.pdf", "身份核验材料（鉴恪全套）.pdf", "PDF"),
            ("B4", "网签确认书（手拉手）", "B4.docx", "网签确认书（手拉手）.docx", "DOCX"),
            (
                "B5",
                "居间方及合同方不一致确认书",
                "B5.docx",
                "居间方及合同方不一致确认书.docx",
                "DOCX",
            ),
            ("B6", "商用税费计算表", None, "商用税费计算表.xlsx", "XLSX"),
            ("B7", "住宅税费公示表", "B7.jpg", "住宅税费公示表.jpg", "JPG"),
            ("B8", "网签确认书【无居间】", "B8.docx", "网签确认书【无居间】.docx", "DOCX"),
            ("B9", "网签服务确认书【鉴恪】", "B9.doc", "网签服务确认书【鉴恪】.doc", "DOC"),
        ),
    ),
    (
        "common",
        "常用文书",
        "收据、承诺书、交接书、委托与解约协议",
        (
            ("C1", "收款收据", "C1.doc", "收款收据.doc", "DOC"),
            ("C2", "测试版承诺书", "C2.docx", "测试版承诺书.docx", "DOCX"),
            ("C3", "承诺书【出售方有代理人】", "C3.doc", "承诺书【出售方有代理人】.doc", "DOC"),
            ("C4", "承诺书【买售方有代理人】", "C4.doc", "承诺书【买售方有代理人】.doc", "DOC"),
            ("C5", "上海市居住房屋租赁合同", "C5.doc", "上海市居住房屋租赁合同.doc", "DOC"),
            ("C6", "承租人放弃优先购买切结书", "C6.doc", "承租人放弃优先购买切结书.doc", "DOC"),
            ("C7", "房屋家具清单", "C7.doc", "房屋家具清单.doc", "DOC"),
            ("C8", "房屋交接书", "C8.doc", "房屋交接书.doc", "DOC"),
            (
                "C9",
                "配偶同意出售承诺书（到场版）",
                "C9.doc",
                "配偶同意出售承诺书（到场版）.doc",
                "DOC",
            ),
            (
                "C10",
                "配偶同意出售承诺（未到场）",
                "C10.doc",
                "配偶同意出售承诺（未到场）.doc",
                "DOC",
            ),
            ("C11", "租约转让协议", "C11.doc", "租约转让协议.doc", "DOC"),
            ("C12", "产证等材料收据", "C12.doc", "产证等材料收据.doc", "DOC"),
            ("C13", "账号确认书", "C13.doc", "账号确认书.doc", "DOC"),
            ("C14", "公证委托【出售方】", "C14.docx", "公证委托【出售方】.docx", "DOCX"),
            ("C15", "公证委托【购买方】", "C15.doc", "公证委托【购买方】.doc", "DOC"),
            ("C16", "中介方承担事宜承诺函", "C16.doc", "中介方承担事宜承诺函.doc", "DOC"),
            ("C17", "解约协议（买卖合意解除）", "C17.doc", "解约协议（买卖合意解除）.doc", "DOC"),
            (
                "C18",
                "解约协议（居间合意解除）",
                "C18.docx",
                "解约协议（居间合意解除）.docx",
                "DOCX",
            ),
            ("C19", "未到场确认(上家)", "C19.doc", "未到场确认(上家).doc", "DOC"),
            ("C20", "未到场确认(下家)", "C20.doc", "未到场确认(下家).doc", "DOC"),
            ("C21", "贷款承诺函", "C21.pdf", "贷款承诺函.pdf", "PDF"),
        ),
    ),
    (
        "trading",
        "交易中心文书",
        "拉产调、身份核验、住房情况与抵押借款",
        (
            ("D1", "委托书（拉产调）", "D1.doc", "委托书（拉产调）.doc", "DOC"),
            ("D2", "委托书（身份核验）", "D2.doc", "委托书（身份核验）.doc", "DOC"),
            ("D3", "家庭住房情况成员表", "D3.doc", "家庭住房情况成员表.doc", "DOC"),
            ("D4", "房地产抵押借款合同", "D4.doc", "房地产抵押借款合同.doc", "DOC"),
            ("D5", "领证声明", "D5.pdf", "领证声明.pdf", "PDF"),
            ("D6", "涉税表扫描件", "D6.pdf", "涉税表扫描件.pdf", "PDF"),
        ),
    ),
)


def _login(client: TestClient, account: str = "admin", password: str = ADMIN_PASSWORD) -> None:
    client.cookies.clear()
    response = client.post(LOGIN, json={"account": account, "password": password}, headers=ORIGIN)
    assert response.status_code == 200, response.text


def _login_viewer(client: TestClient) -> None:
    _login(client, "viewer", VIEWER_PASSWORD)


def _grant_contract_signer(db: Session, user_id: int = 2) -> None:
    """种入内置签约员角色并授予指定用户（与 20261222_0033 迁移同口径）。"""
    role = Role(
        code=CONTRACT_SIGNER_ROLE_CODE,
        name="签约员",
        data_scope="self",
        is_builtin=True,
    )
    db.add(role)
    db.flush()
    db.add(UserRole(user_id=user_id, role_id=role.id))
    db.commit()


def _expected_items() -> list[tuple[str, str, str | None, str, str]]:
    return [item for _, _, _, items in _EXPECTED_GROUPS for item in items]


def _expected_stored_names() -> list[str]:
    return sorted(item[2] for item in _expected_items() if item[2] is not None)


def _table_counts(db: Session) -> dict[str, int]:
    db.expire_all()
    return {
        table.name: db.scalar(select(func.count()).select_from(table)) or 0
        for table in Base.metadata.sorted_tables
    }


def test_auth_requires_contract_signer_role(client: TestClient, db: Session) -> None:
    client.cookies.clear()
    for url in (FILES, f"{FILES}/A1/download"):
        response = client.get(url)
        assert response.status_code == 401
        assert response.json()["code"] == 40101
        assert response.json()["message"] == "未登录或登录已过期"

    _login(client)  # 种子管理员初始 must_change_password=True，改密拦截优先于角色校验
    for url in (FILES, f"{FILES}/A1/download"):
        response = client.get(url)
        assert response.status_code == 403
        assert response.json()["code"] == 40303
        assert response.json()["message"] == "请先修改初始密码"

    # 普通销售角色且没有任何业务权限键：没有签约员角色 → 403 40301（不再只校验登录）。
    _login_viewer(client)
    for url in (FILES, f"{FILES}/A1/download"):
        response = client.get(url)
        assert response.status_code == 403
        assert response.json()["code"] == 40301
        assert response.json()["message"] == "合同工具仅对签约员角色开放"

    # 授予签约员角色后可用（角色本身不附带业务权限，证明不依赖权限键）。
    _grant_contract_signer(db)
    role_ids = list(db.scalars(select(UserRole.role_id).where(UserRole.user_id == 2)))
    permission_count = db.scalar(
        select(func.count()).select_from(RolePermission).where(RolePermission.role_id.in_(role_ids))
    )
    assert permission_count == 0
    _login_viewer(client)
    assert client.get(FILES).status_code == 200
    assert client.get(f"{FILES}/A1/download").status_code == 200

    # 管理员恒可用：不需要签约员角色，只要已改初始密码。
    db.execute(update(User).where(User.id == 1).values(must_change_password=False))
    db.commit()
    _login(client)
    assert client.get(FILES).status_code == 200
    assert client.get(f"{FILES}/A1/download").status_code == 200


def test_catalog_structure_order_sizes_and_resources(client: TestClient, db: Session) -> None:
    _grant_contract_signer(db)
    _login_viewer(client)
    response = client.get(FILES)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert set(body) == {"groups", "total_count", "downloadable_count"}
    assert body["total_count"] == 49
    assert body["downloadable_count"] == 48
    assert len(body["groups"]) == 4

    assert sorted(path.name for path in SOURCE_DIR.iterdir()) == _expected_stored_names()
    assert sorted(path.name for path in RESOURCE_DIR.iterdir()) == _expected_stored_names()
    assert len(list(RESOURCE_DIR.iterdir())) == 48
    assert not (RESOURCE_DIR / "B6.xlsx").exists()

    flat: list[dict] = []
    for group, (group_id, title, description, expected_items) in zip(
        body["groups"], _EXPECTED_GROUPS, strict=True
    ):
        assert set(group) == {"id", "title", "description", "items"}
        assert group["id"] == group_id
        assert group["title"] == title
        assert group["description"] == description
        assert len(group["items"]) == len(expected_items)
        for item, (file_id, name, stored_name, download_name, ext) in zip(
            group["items"], expected_items, strict=True
        ):
            assert set(item) == {
                "id",
                "name",
                "download_name",
                "ext",
                "enabled",
                "size_bytes",
                "download_url",
            }
            assert item["id"] == file_id
            assert item["name"] == name
            assert item["download_name"] == download_name
            assert item["ext"] == ext
            enabled = stored_name is not None
            assert item["enabled"] is enabled
            if enabled:
                assert item["download_url"] == f"/api/v1/contract-tool/files/{file_id}/download"
                source = SOURCE_DIR / stored_name
                resource = RESOURCE_DIR / stored_name
                assert resource.is_file() and source.is_file()
                assert resource.read_bytes() == source.read_bytes()
                assert item["size_bytes"] == resource.stat().st_size == source.stat().st_size > 0
                assert download_name.lower().endswith(f".{ext.lower()}")
            else:
                assert item["download_url"] is None
                assert item["size_bytes"] is None
                assert item["download_name"] == "商用税费计算表.xlsx"
                assert item["ext"] == "XLSX"
            flat.append(item)

    assert [item["id"] for item in flat] == [item[0] for item in _expected_items()]
    assert [len(group["items"]) for group in body["groups"]] == [13, 9, 21, 6]
    assert flat[0]["id"] == "A1"
    assert flat[-1]["id"] == "D6"
    assert [
        item["id"]
        for item in flat
        if item["id"] in {"A13", "B1", "B6", "B7", "C1", "C21", "D1", "D6"}
    ] == [
        "A13",
        "B1",
        "B6",
        "B7",
        "C1",
        "C21",
        "D1",
        "D6",
    ]
    b6 = next(item for item in flat if item["id"] == "B6")
    assert b6 == {
        "id": "B6",
        "name": "商用税费计算表",
        "download_name": "商用税费计算表.xlsx",
        "ext": "XLSX",
        "enabled": False,
        "size_bytes": None,
        "download_url": None,
    }
    assert body["total_count"] == len(flat)
    assert body["downloadable_count"] == sum(1 for item in flat if item["enabled"])

    schema = app.openapi()
    assert set(schema["paths"]["/api/v1/contract-tool/files"]) == {"get"}
    assert set(schema["paths"]["/api/v1/contract-tool/files/{file_id}/download"]) == {"get"}


def test_all_48_downloads_have_headers_encoded_names_and_exact_bytes(
    client: TestClient, db: Session
) -> None:
    _grant_contract_signer(db)
    _login_viewer(client)
    catalog_body = client.get(FILES).json()
    items = [item for group in catalog_body["groups"] for item in group["items"] if item["enabled"]]
    assert len(items) == 48
    expected_by_id = {item[0]: item for item in _expected_items()}
    seen_exts: set[str] = set()

    for item in items:
        file_id = item["id"]
        stored_name = expected_by_id[file_id][2]
        assert stored_name is not None
        response = client.get(item["download_url"])
        assert response.status_code == 200, file_id
        assert response.content == (SOURCE_DIR / stored_name).read_bytes()
        assert response.content == (RESOURCE_DIR / stored_name).read_bytes()
        assert response.headers["content-type"] == EXPECTED_CONTENT_TYPES[item["ext"]]
        assert response.headers["content-length"] == str(len(response.content))
        assert response.headers["content-length"] == str(item["size_bytes"])
        assert response.headers["cache-control"] == "private, no-store"
        assert response.headers["x-content-type-options"] == "nosniff"

        disposition = response.headers["content-disposition"]
        match = re.fullmatch(
            r'attachment; filename="([A-Za-z0-9._-]+)"; filename\*=UTF-8\'\'([^\s;]+)',
            disposition,
        )
        assert match is not None, disposition
        fallback, encoded = match.groups()
        assert fallback == f"{file_id}.{item['ext'].lower()}"
        assert fallback.isascii()
        assert encoded == quote(item["download_name"], safe="")
        assert encoded == quote(expected_by_id[file_id][3], safe="")
        assert "+" not in encoded and " " not in encoded
        assert unquote(encoded) == item["download_name"]
        assert unquote(encoded).endswith(f".{item['ext'].lower()}")

        header_text = " ".join(f"{key}: {value}" for key, value in response.headers.items())
        assert str(RESOURCE_DIR) not in header_text
        assert "/Users/" not in header_text
        assert "resources/contract_tool" not in header_text
        seen_exts.add(item["ext"])

    assert seen_exts == set(EXPECTED_CONTENT_TYPES)
    # 抽查含空格与特殊字符的下载名编码：空格必须为 %20，中文可解码还原。
    spot = client.get(f"{FILES}/A13/download")
    assert spot.status_code == 200
    encoded_spot = spot.headers["content-disposition"].split("filename*=UTF-8''", 1)[1]
    assert " " not in encoded_spot and "%20" in encoded_spot
    assert unquote(encoded_spot) == "瑞阳【刘总店】第九、十条 违约责任.doc"


@pytest.mark.parametrize(
    "file_id",
    [
        "B6",
        "Z9",
        "A0",
        "a1",
        "A1.docx",
        "A1/extra",
        "..%2F..%2Fetc%2Fpasswd",
        "%2e%2e%2f%2e%2e%2fetc%2fpasswd",
        "..%5C..%5Cetc%5Cpasswd",
    ],
)
def test_download_rejections_use_404_contract_without_path_leak(
    client: TestClient, db: Session, file_id: str
) -> None:
    _grant_contract_signer(db)
    _login_viewer(client)
    response = client.get(f"{FILES}/{file_id}/download")
    assert response.status_code == 404, file_id
    body = response.json()
    assert body["code"] == NOT_FOUND_CODE != 0
    assert body["message"] == NOT_FOUND_MESSAGE
    assert "content-disposition" not in response.headers
    assert str(RESOURCE_DIR) not in response.text
    assert "/Users/" not in response.text
    assert "resources" not in response.text
    assert "passwd" not in response.text.lower()


def test_missing_resource_returns_404_and_catalog_fails_loudly(
    client: TestClient, db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _grant_contract_signer(db)
    _login_viewer(client)
    monkeypatch.setattr(catalog, "RESOURCE_DIR", tmp_path)
    response = client.get(f"{FILES}/A1/download")
    assert response.status_code == 404
    assert response.json()["code"] == NOT_FOUND_CODE
    assert response.json()["message"] == NOT_FOUND_MESSAGE
    with pytest.raises(RuntimeError, match="A1"):
        queries.get_file_catalog()


def test_read_endpoints_do_not_write_database_or_audit(client: TestClient, db: Session) -> None:
    _grant_contract_signer(db)
    _login_viewer(client)
    before = _table_counts(db)
    before_audit = db.scalar(select(func.count()).select_from(AuditLog))
    assert before_audit is not None

    assert client.get(FILES).status_code == 200
    for file_id in ("A1", "B7", "C21", "D6"):
        assert client.get(f"{FILES}/{file_id}/download").status_code == 200
    assert client.get(f"{FILES}/B6/download").status_code == 404
    assert client.get(f"{FILES}/unknown/download").status_code == 404

    assert _table_counts(db) == before
    db.expire_all()
    assert db.scalar(select(func.count()).select_from(AuditLog)) == before_audit
