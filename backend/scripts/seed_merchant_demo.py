"""商户门店模块演示种子（docs/To-do/003-商户门店模块.md §10）。

幂等写入画板同款假数据：4 名销售、12 家门店、25 名经纪人。
仅 local/development/test 可执行；全部为假数据，不含真实客户信息。

用法：
    ./.venv/bin/python scripts/seed_merchant_demo.py
"""

import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models import Department, MerchantAgent, MerchantStore, Role, User, UserRole

ALLOWED_ENVIRONMENTS = {"local", "development", "test"}
DEMO_PASSWORD = "Demo@12345"

# 画板 Main.dc.html / Agents.dc.html 的同款假数据（name, phone）。
SALES_SEEDS: list[tuple[str, str, str, str]] = [
    ("沈嘉禾", "shenjh", "15800003307", "active"),
    ("许文澜", "xuwl", "13700009042", "disabled"),
    ("陆时雨", "lusy", "18600002275", "pending"),
    ("林知夏", "linzx", "13700001234", "active"),
]

# 门店按画板 1 的顺序；agents 为该店经纪人（姓名, 手机号, 状态, 备注）。
StoreSeed = tuple[str, str, str, str, str, str, str, str, list[tuple[str, str, str, str]]]

STORE_SEEDS: list[StoreSeed] = [
    (
        "静安寺门店",
        "沈嘉禾",
        "上海澄明房地产经纪有限公司",
        "静安区",
        "南京西路",
        "南京西路1266号恒隆广场2座31F",
        "上海澄明房地产经纪有限公司",
        "active",
        [
            ("王骁", "13800004021", "active", "主力报单人"),
            ("李梦琪", "13900008870", "active", ""),
            ("周子昂", "13700002156", "active", ""),
            ("陈一鸣", "13600007742", "active", ""),
            ("赵倩", "13500009981", "disabled", "产假中，暂停接单"),
        ],
    ),
    (
        "陆家嘴门店",
        "沈嘉禾",
        "上海澄明房地产经纪有限公司",
        "浦东新区",
        "陆家嘴",
        "世纪大道8号国金中心二期18F",
        "上海澄明房地产经纪有限公司",
        "active",
        [
            ("高远", "13800005567", "active", ""),
            ("唐雪", "13700003308", "active", ""),
            ("孙立", "13600001189", "active", ""),
        ],
    ),
    (
        "徐家汇门店",
        "许文澜",
        "上海栖居房产经纪有限公司",
        "徐汇区",
        "徐家汇",
        "漕溪北路88号圣爱大厦9F",
        "上海栖居房产经纪有限公司",
        "active",
        [
            ("林晓", "13900007731", "active", "徐家汇主力"),
            ("马超", "13700006612", "active", ""),
            ("苏芮", "13600000094", "active", ""),
            ("顾晨", "13500008830", "active", ""),
        ],
    ),
    (
        "大宁门店",
        "陆时雨",
        "上海栖居房产经纪有限公司",
        "静安区",
        "大宁",
        "共和新路1988号3F",
        "上海栖居房产经纪有限公司",
        "active",
        [
            ("蒋文", "13800003321", "active", ""),
            ("方圆", "13700005560", "active", ""),
        ],
    ),
    (
        "中山公园门店",
        "沈嘉禾",
        "上海澄明房地产经纪有限公司",
        "长宁区",
        "中山公园",
        "长宁路1018号龙之梦12F",
        "上海澄明房地产经纪有限公司",
        "active",
        [
            ("刘畅", "13900006620", "active", ""),
            ("郑洁", "13500007715", "active", ""),
            ("吴霖", "13700004402", "disabled", "转岗中"),
        ],
    ),
    (
        "前滩门店",
        "许文澜",
        "",
        "浦东新区",
        "前滩",
        "东育路588号5F",
        "",
        "active",
        [("罗佳", "13700001156", "active", "")],
    ),
    (
        "七宝门店",
        "陆时雨",
        "上海邻家房地产经纪有限公司",
        "闵行区",
        "七宝",
        "漕宝路3369号2F",
        "上海邻家房地产经纪有限公司",
        "active",
        [],
    ),
    (
        "虹桥门店",
        "林知夏",
        "上海邻家房地产经纪有限公司",
        "闵行区",
        "虹桥",
        "申长路688号8F",
        "上海邻家房地产经纪有限公司",
        "active",
        [
            ("韩雪", "13800006641", "active", ""),
            ("程野", "13600002287", "active", ""),
        ],
    ),
    (
        "金桥门店",
        "沈嘉禾",
        "上海澄明房地产经纪有限公司",
        "浦东新区",
        "金桥",
        "金桥路1388号4F",
        "上海澄明房地产经纪有限公司",
        "active",
        [("何静", "13800002290", "active", "")],
    ),
    (
        "莘庄门店",
        "陆时雨",
        "上海邻家房地产经纪有限公司",
        "闵行区",
        "莘庄",
        "莘建路200号3F",
        "上海邻家房地产经纪有限公司",
        "active",
        [("邓超", "13800009910", "active", "")],
    ),
    (
        "五角场门店",
        "林知夏",
        "上海邻家房地产经纪有限公司",
        "杨浦区",
        "五角场",
        "淞沪路269号创智天地6F",
        "上海邻家房地产经纪有限公司",
        "disabled",
        [
            ("沈昊", "13900004478", "disabled", "门店停用"),
            ("曹雨", "13600009903", "disabled", "门店停用"),
        ],
    ),
    (
        "曹杨门店",
        "许文澜",
        "上海栖居房产经纪有限公司",
        "普陀区",
        "曹杨",
        "枫桥路88号1F",
        "上海栖居房产经纪有限公司",
        "disabled",
        [("谢婷", "13500007749", "disabled", "门店停用")],
    ),
]


def _ensure_sales(db: Session) -> tuple[dict[str, User], int]:
    department = db.scalar(select(Department).where(Department.name == "销售中心"))
    role = db.scalar(select(Role).where(Role.code == "sales"))
    if department is None or role is None:
        raise SystemExit("缺少基础种子：销售中心部门或 sales 角色")
    created = 0
    users: dict[str, User] = {}
    for name, account, phone, status in SALES_SEEDS:
        user = db.scalar(select(User).where(User.account == account))
        if user is None:
            user = User(
                name=name,
                account=account,
                phone=phone,
                password_hash=hash_password(DEMO_PASSWORD),
                department_id=department.id,
                status=status,
                must_change_password=True,
            )
            db.add(user)
            db.flush()
            created += 1
        links = set(db.scalars(select(UserRole.role_id).where(UserRole.user_id == user.id)).all())
        if role.id not in links:
            db.add(UserRole(user_id=user.id, role_id=role.id))
        users[name] = user
    return users, created


def seed_merchant_demo(db: Session) -> str:
    if settings.environment not in ALLOWED_ENVIRONMENTS:
        raise SystemExit(f"seed_merchant_demo 仅允许在 {sorted(ALLOWED_ENVIRONMENTS)} 执行")

    users, created_users = _ensure_sales(db)
    created_stores = 0
    created_agents = 0
    for seed in STORE_SEEDS:
        name, owner_name, company, district, area, address, invoice, status, agents = seed
        owner = users[owner_name]
        store = db.scalar(select(MerchantStore).where(MerchantStore.name == name))
        if store is None:
            store = MerchantStore(
                owner_id=owner.id,
                name=name,
                company=company or None,
                district=district or None,
                area=area or None,
                address=address or None,
                invoice_title=invoice or None,
                status=status,
                remark=None,
            )
            db.add(store)
            db.flush()
            created_stores += 1
        existing = set(
            db.scalars(select(MerchantAgent.name).where(MerchantAgent.store_id == store.id)).all()
        )
        for agent_name, phone, agent_status, remark in agents:
            if agent_name in existing:
                continue
            db.add(
                MerchantAgent(
                    store_id=store.id,
                    name=agent_name,
                    phone=phone,
                    status=agent_status,
                    remark=remark or None,
                )
            )
            created_agents += 1
    db.commit()
    return (
        f"商户门店演示数据就绪：销售新建 {created_users}，门店新建 {created_stores}，"
        f"经纪人新建 {created_agents}"
    )


def main() -> None:
    with SessionLocal() as db:
        print(seed_merchant_demo(db))
        print("登录：admin / Admin@12345（演示用户密码 Demo@12345）")


if __name__ == "__main__":
    sys.exit(main())
