-- 审计日志只追加：为应用连接账号 app_rw 授予 audit_logs 的 SELECT/INSERT/DELETE，
-- 显式回收 UPDATE（02-登录与认证.md §6.5、S2-S07）；DELETE 仅用于 180 天保留期清理
-- （backend/app/services/audit/exports.py 的 purge 任务），业务代码不得改写历史日志。
-- 导出任务表 audit_export_tasks 需要读写：创建/轮询/过期清理。
-- 幂等：角色不存在则创建，重复执行不报错。生产由 DBA 以超级用户执行。
--
-- 口令禁止写死在仓库：执行前通过 -v app_password=... 注入（或从密钥管理读取）。
-- 用法：psql "$DATABASE_URL" -v app_password="$APP_RW_PASSWORD" -f backend/scripts/audit_grants.sql

\set ON_ERROR_STOP on

-- 未注入 app_password 时 psql 会直接报语法错误中断；空串则显式失败，避免建出默认口令账号。
SELECT length(:'app_password') > 0 AS app_password_ok \gset
\if :app_password_ok
\else
DO $$
BEGIN
    RAISE EXCEPTION '缺少 app_password：请用 -v app_password=... 注入，禁止使用默认口令';
END
$$;
\endif

SELECT 'CREATE ROLE app_rw LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') \gexec
ALTER ROLE app_rw WITH PASSWORD :'app_password';

REVOKE ALL ON TABLE audit_logs FROM app_rw;
GRANT SELECT, INSERT, DELETE ON TABLE audit_logs TO app_rw;
GRANT USAGE ON SCHEMA public TO app_rw;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE audit_export_tasks TO app_rw;

-- 其余业务表按需授予读写；此处只声明审计表的边界。
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    users, roles, user_roles, role_permissions, departments, sessions, auth_login_attempts
TO app_rw;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
