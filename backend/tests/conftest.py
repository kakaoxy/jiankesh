import os
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, text
from sqlalchemy.orm import Session, sessionmaker

import app.core.idempotency as idempotency_module
import app.services.finance.imports.tasks as finance_import_tasks
from app.core.config import settings
from app.core.db import get_db
from app.core.security import hash_password
from app.main import app
from app.models import (
    AuditExportTask,
    AuditLog,
    AuthLoginAttempt,
    AuthSession,
    Base,
    Department,
    FinanceBranchReminderSetting,
    FinanceImportBatch,
    FinanceImportRow,
    FinanceOrder,
    FinancePayment,
    FinanceReceipt,
    FinanceReceivableSettlement,
    FinanceSetting,
    IdempotencyRecord,
    MiniappWechatBinding,
    MortgageOrder,
    OrderAttachment,
    OrderEvent,
    OrderMerchantLedger,
    OrderMerchantLedgerLog,
    OrderMerchantLedgerPayment,
    OrderNumberSequence,
    OrderReassignmentRequest,
    OrderTransferMaintenance,
    PerformanceAccount,
    PerformanceBatch,
    PerformanceLedgerEntry,
    PerformanceManagerAssignment,
    PerformanceOrderLock,
    PerformancePayout,
    PerformanceRuleVersion,
    Role,
    RolePermission,
    User,
    UserRole,
    UserWechatBinding,
    WechatNotification,
    WorkbenchReporterGroup,
    WorkbenchReporterGroupMember,
)

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://jiankesh:jiankesh_dev@127.0.0.1:5433/jiankesh_test",
)

engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

ORIGIN = {"origin": settings.app_origin}


@pytest.fixture(scope="session", autouse=True)
def _prepare_database() -> Generator[None, None, None]:
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with engine.begin() as connection:
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_idempotency_records_key "
                "ON idempotency_records (token_hash, method, path, idem_key)"
            )
        )
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def _local_attachment_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    """测试默认走本地磁盘，避免开发 .env 指向 OSS 时误连真实桶。"""
    monkeypatch.setattr(settings, "order_attachment_backend", "local")


@pytest.fixture(autouse=True)
def _isolate_idempotency_database(monkeypatch: pytest.MonkeyPatch) -> None:
    """幂等中间件的模块级 SessionLocal 统一指向测试引擎，不能依赖本地 .env 的开发库。"""
    monkeypatch.setattr(idempotency_module, "SessionLocal", TestingSessionLocal)


@pytest.fixture(autouse=True)
def _isolate_import_parse_database(monkeypatch: pytest.MonkeyPatch) -> None:
    """解析后台任务独立会话统一指向测试引擎，避免上传测试写开发库。"""
    monkeypatch.setattr(finance_import_tasks, "session_factory", TestingSessionLocal)


@pytest.fixture(autouse=True)
def _clean_tables() -> Generator[None, None, None]:
    with TestingSessionLocal() as db:
        for model in (
            AuditExportTask,
            AuthLoginAttempt,
            AuditLog,
            AuthSession,
            PerformancePayout,
            PerformanceLedgerEntry,
            PerformanceBatch,
            PerformanceOrderLock,
            PerformanceAccount,
            PerformanceManagerAssignment,
            PerformanceRuleVersion,
            FinanceImportRow,
            FinanceImportBatch,
            FinanceReceivableSettlement,
            FinanceReceipt,
            FinancePayment,
            FinanceBranchReminderSetting,
            FinanceSetting,
            FinanceOrder,
            IdempotencyRecord,
            OrderAttachment,
            OrderEvent,
            OrderMerchantLedgerLog,
            OrderMerchantLedgerPayment,
            OrderMerchantLedger,
            OrderReassignmentRequest,
            OrderTransferMaintenance,
            WorkbenchReporterGroupMember,
            WorkbenchReporterGroup,
            MortgageOrder,
            OrderNumberSequence,
            UserRole,
            RolePermission,
            WechatNotification,
            UserWechatBinding,
            MiniappWechatBinding,
            User,
            Role,
            Department,
        ):
            db.execute(delete(model))
        db.commit()
        department = Department(id=1, name="运营中心", sort_order=1)
        role = Role(id=1, code="admin", name="管理员", data_scope="all", is_builtin=True)
        viewer_role = Role(id=2, code="sales", name="销售", data_scope="self_store")
        db.add_all([department, role, viewer_role])
        db.flush()
        db.add_all(
            [
                RolePermission(role_id=1, permission_key="system.user.view"),
                RolePermission(role_id=1, permission_key="system.role.view"),
            ]
        )
        admin = User(
            id=1,
            name="陈知行",
            account="admin",
            phone="13800000000",
            password_hash=hash_password("Admin@12345"),
            department_id=1,
            status="active",
            must_change_password=True,
        )
        viewer = User(
            id=2,
            name="李四",
            account="viewer",
            phone="13900000001",
            password_hash=hash_password("Viewer@12345"),
            department_id=1,
            status="active",
            must_change_password=False,
        )
        db.add_all([admin, viewer])
        db.flush()
        db.add_all([UserRole(user_id=1, role_id=1), UserRole(user_id=2, role_id=2)])
        # 种子数据显式指定主键，必须同步序列，否则后续插入会撞主键。
        for table in ("departments", "roles", "users"):
            db.execute(
                text(
                    f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                    f"COALESCE((SELECT MAX(id) FROM {table}), 1))"
                )
            )
        db.commit()
    yield


@pytest.fixture
def db() -> Generator[Session, None, None]:
    with TestingSessionLocal() as session:
        yield session


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        with TestingSessionLocal() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
