"""合作银行模块 API 验收：A5–A8、D1–D3、P2（脚本运行前请先 seed --reset）。"""

import subprocess
import sys
from pathlib import Path

import httpx

BASE = "http://127.0.0.1:8000"
ROOT = Path(__file__).resolve().parents[1]
HEADERS = {"Origin": "http://127.0.0.1:3000", "Referer": "http://127.0.0.1:3000/banks"}

failures: list[str] = []


def check(name: str, ok: bool, detail: object = "") -> None:
    print(f"{'PASS' if ok else 'FAIL'} {name} {detail if not ok else ''}")
    if not ok:
        failures.append(name)


def main() -> int:
    client = httpx.Client(base_url=BASE, trust_env=False, headers=HEADERS, timeout=20)
    assert client.post("/api/v1/auth/login", json={"account": "chenzx", "password": "Demo@12345"}).status_code == 200

    # D1 名册聚合
    roster = client.get("/api/v1/banks/roster").json()
    items = roster["items"]
    check("D1 名册 9 机构", len(items) == 9, len(items))
    by_name = {item["bank_name"] + item["branch_name"]: item for item in items}
    zhongxin = by_name["中信银行总行"]
    check("D1 中信 6.3/—/1", (zhongxin["pub_rate"], zhongxin["pri_rate"], zhongxin["sub_rate"]) == ("6.3", None, "1"))
    check("D1 建行 0 在职", by_name["建设银行杨浦"]["officers_active"] == 0)
    check("D1 覆盖 6 区", roster["summary"]["district_count"] == 6)
    check("D1 覆盖 8/9 机构", roster["summary"]["covered_branch_count"] == 8)

    # D2 机构字段
    branch = client.get("/api/v1/banks/branches/2").json()
    check("D2 建档 2025-03-18 林晚晴", branch["created_at"].startswith("2025-03-18") and branch["created_by_name"] == "林晚晴")
    check("D2 联系电话", branch["phone"] == "021-00000002")
    check("D2 对接 王敏", branch["contact_department"] == "零售信贷部" and branch["contact_name"] == "王敏")
    check("D2 现行 V4", branch["current_policy"]["version_no"] == 4)

    # D3 信贷员统计
    stats = client.get("/api/v1/loan-officers/stats").json()
    check("D3 24/7/31", (stats["active_total"], stats["left_total"], stats["total"]) == (24, 7, 31), stats)
    check("D3 覆盖 8 机构", stats["covered_branch_count"] == 8 and stats["branch_total"] == 9)

    # A5 银行简称唯一
    dup = client.post("/api/v1/banks", json={"name": "验收重复银行", "short_name": "兴业"})
    check("A5 重名 409/40920", dup.status_code == 409 and dup.json().get("code") == 40920, dup.text)
    created = client.post("/api/v1/banks", json={"name": "验收测试银行", "short_name": "验收行"})
    check("A5 新建 201", created.status_code == 201, created.text)
    again = client.post("/api/v1/banks", json={"name": "验收测试银行二", "short_name": "验收行"})
    check("A5 新建后再重名 409", again.status_code == 409 and again.json().get("code") == 40920, again.text)

    # A6 政策生效日回溯拒绝
    back = client.post(
        "/api/v1/banks/branches/2/policies",
        json={"pub_rate": "9.9", "effective_from": "2026-11-01"},
    )
    check("A6 回溯 422/42211", back.status_code == 422 and back.json().get("code") == 42211, back.text)
    before = client.post(
        "/api/v1/banks/branches/2/policies",
        json={"pub_rate": "9.9", "effective_from": "2025-01-01"},
    )
    check("P2 建档前 422/42212", before.status_code == 422 and before.json().get("code") == 42212, before.text)

    # A7 发布新版本与旧版收口
    published = client.post(
        "/api/v1/banks/branches/2/policies",
        json={"pub_rate": "7.0", "effective_from": "2027-02-01"},
    )
    check("A7 发布 201", published.status_code == 201, published.text)
    detail = client.get("/api/v1/banks/branches/2").json()
    current = detail["current_policy"]
    check("A7 现行 V5 待生效", current["version_no"] == 5 and current["status"] == "pending" and current["is_current"] is True, current)
    versions = client.get("/api/v1/banks/branches/2/policies").json()["items"]
    old = next(v for v in versions if v["version_no"] == 4)
    check("A7 V4 止于 2027-01-31", old["effective_to"] == "2027-01-31" and old["is_current"] is False and old["status"] == "effective", old)
    roster_after = client.get("/api/v1/banks/roster").json()
    branch_after = next(i for i in roster_after["items"] if i["branch_id"] == 2)
    check("A7 名册切到 V5 口径", branch_after["pub_rate"] == "7" and branch_after["effective_from"] == "2027-02-01", branch_after)

    # A8 同机构手机唯一、跨机构可重复
    phone = "13900001111"
    first = client.post(
        "/api/v1/loan-officers",
        json={"branch_id": 4, "name": "验收甲", "phone": phone, "status": "active"},
    )
    check("A8 首建 201", first.status_code == 201, first.text)
    other = client.post(
        "/api/v1/loan-officers",
        json={"branch_id": 2, "name": "验收乙", "phone": phone, "status": "active"},
    )
    check("A8 跨机构同号 201", other.status_code == 201, other.text)
    dup_officer = client.post(
        "/api/v1/loan-officers",
        json={"branch_id": 4, "name": "验收丙", "phone": phone, "status": "active"},
    )
    check("A8 同机构同号 409/40923", dup_officer.status_code == 409 and dup_officer.json().get("code") == 40923, dup_officer.text)

    subprocess.run([str(ROOT / "backend/.venv/bin/python"), "scripts/seed_bank_demo.py", "--reset"], cwd=ROOT / "backend", check=True, stdout=subprocess.DEVNULL)
    print(f"\n{'ALL PASS' if not failures else 'FAILURES: ' + ', '.join(failures)}")
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
