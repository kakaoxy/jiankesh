-- 审计日志只追加：为应用连接账号 app_rw 授予 audit_logs 的 SELECT/INSERT，
-- 显式回收 UPDATE/DELETE（02-登录与认证.md §6.5、S2-S07）。
-- 幂等：角色不存在则创建，重复执行不报错。生产由 DBA 以超级用户执行。
-- 用法：psql "$DATABASE_URL" -f backend/scripts/audit_grants.sql

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
        CREATE ROLE app_rw LOGIN PASSWORD 'change_me_in_production';
    END IF;
END
$$;

REVOKE ALL ON TABLE audit_logs FROM app_rw;
GRANT SELECT, INSERT ON TABLE audit_logs TO app_rw;
GRANT USAGE ON SCHEMA public TO app_rw;

-- 其余业务表按需授予读写；此处只声明审计表的边界。
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    users, roles, user_roles, role_permissions, departments, sessions, auth_login_attempts
TO app_rw;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
