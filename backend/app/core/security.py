import hashlib
import hmac
import secrets
import threading
import time
from collections import deque

import bcrypt

from app.core.config import settings

PASSWORD_RULE_MESSAGE = "密码需 8–32 位且包含至少 3 类字符，不能与账号相同或含连续重复字符"
# bcrypt 只取前 72 字节，超出部分被静默丢弃；不设上限会让两个不同密码产生同一 hash。
BCRYPT_MAX_PASSWORD_BYTES = 72

_dummy_hash: str | None = None


def hash_password(password: str) -> str:
    """bcrypt hash，cost 固定取配置（默认 12）。

    超过 72 字节直接抛错：静默截断会让“密码后半段不同”的两个密码等价。
    上层入口（create/change_password/重置）已用 validate_password 拦截，这里只做兜底。
    """
    if len(password.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
        raise ValueError("密码超过 72 字节，无法安全哈希")
    return bcrypt.hashpw(
        password.encode("utf-8"), bcrypt.gensalt(rounds=settings.bcrypt_cost)
    ).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        # 非法 hash 视为校验失败，不向调用方泄露存储细节。
        return False


def dummy_password_hash() -> str:
    """账号不存在时也执行一次等价 bcrypt 校验，降低账号枚举的时间差异。"""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = hash_password(secrets.token_urlsafe(24))
    return _dummy_hash


def validate_password(password: str, account: str) -> str | None:
    """校验密码规则；通过返回 None，否则返回统一中文错误文案。"""
    if not 8 <= len(password) <= 32:
        return PASSWORD_RULE_MESSAGE
    if len(password.encode("utf-8")) > BCRYPT_MAX_PASSWORD_BYTES:
        return PASSWORD_RULE_MESSAGE
    classes = sum(
        (
            any(char.isupper() for char in password),
            any(char.islower() for char in password),
            any(char.isdigit() for char in password),
            any(not char.isalnum() for char in password),
        )
    )
    if classes < 3:
        return PASSWORD_RULE_MESSAGE
    if password.casefold() == account.strip().casefold():
        return PASSWORD_RULE_MESSAGE
    if any(
        password[index] == password[index + 1] == password[index + 2]
        for index in range(len(password) - 2)
    ):
        return PASSWORD_RULE_MESSAGE
    return None


def generate_session_token() -> tuple[str, str]:
    """返回 (明文 token, SHA-256 hex)；明文只写入 Cookie。"""
    token = secrets.token_urlsafe(32)
    return token, hash_session_token(token)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def login_key_hash(account: str) -> str:
    """输入账号的 HMAC-SHA256，限流表不存明文账号。"""
    normalized = account.strip().lower()
    return hmac.new(
        settings.auth_hmac_secret.encode("utf-8"), normalized.encode("utf-8"), hashlib.sha256
    ).hexdigest()


def mask_phone(phone: str) -> str:
    if len(phone) <= 7:
        return "*" * len(phone)
    return f"{phone[:3]}{'*' * 4}{phone[-4:]}"


def mask_name(name: str) -> str:
    """客户姓名脱敏：保留首字 + **（032 §4.5，销售端仅展示掩码）。"""
    if not name:
        return name
    if "*" in name:
        return name
    return f"{name[:1]}**"


def mask_id_card(value: str) -> str:
    """证件号脱敏：保留前 6 后 4，中间掩码；已脱敏值原样返回。"""
    if not value:
        return value
    if "*" in value:
        return value
    if len(value) <= 10:
        return f"{value[:1]}{'*' * (len(value) - 1)}"
    return f"{value[:6]}{'*' * 8}{value[-4:]}"


class SlidingWindowRateLimiter:
    """进程内滑动窗口限流；单实例开发/单机部署足够。

    每个 key 只保留窗口内的时间戳；key 数达到上限时先清过期桶，再按插入顺序淘汰，
    避免大量来源把内存无限撑大。`acquire`/`release` 供“仅失败计数”的登录限流使用：
    成功时释放本次占位，不消耗共享出口 IP 的额度。
    """

    MAX_KEYS = 4096

    def __init__(self) -> None:
        self._events: dict[str, deque[tuple[float, object]]] = {}
        self._lock = threading.Lock()

    def _prune_locked(
        self, key: str, now: float, window_seconds: int
    ) -> deque[tuple[float, object]] | None:
        events = self._events.get(key)
        if events is None:
            return None
        while events and now - events[0][0] >= window_seconds:
            events.popleft()
        if not events:
            self._events.pop(key, None)
            return None
        return events

    def _make_room_locked(self, now: float, window_seconds: int) -> None:
        if len(self._events) < self.MAX_KEYS:
            return
        stale = [
            key
            for key, events in self._events.items()
            if not events or now - events[-1][0] >= window_seconds
        ]
        for key in stale:
            self._events.pop(key, None)
        while len(self._events) >= self.MAX_KEYS:
            self._events.pop(next(iter(self._events)))

    def acquire(self, key: str, limit: int, window_seconds: int) -> object | None:
        """占用一个额度；达到上限返回 None，否则返回用于 release 的令牌。"""
        now = time.monotonic()
        with self._lock:
            events = self._prune_locked(key, now, window_seconds)
            if events is not None and len(events) >= limit:
                return None
            self._make_room_locked(now, window_seconds)
            events = self._prune_locked(key, now, window_seconds)
            if events is None:
                events = deque()
                self._events[key] = events
            token = object()
            events.append((now, token))
            return token

    def release(self, key: str, token: object, window_seconds: int) -> None:
        """释放 acquire 占用的额度（例如登录成功不计入失败限流）。"""
        now = time.monotonic()
        with self._lock:
            events = self._prune_locked(key, now, window_seconds)
            if events is None:
                return
            for index in range(len(events) - 1, -1, -1):
                if events[index][1] is token:
                    del events[index]
                    break
            if not events:
                self._events.pop(key, None)

    def allow(self, key: str, limit: int, window_seconds: int) -> bool:
        return self.acquire(key, limit, window_seconds) is not None

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


change_password_limiter = SlidingWindowRateLimiter()
change_phone_limiter = SlidingWindowRateLimiter()
wechat_login_limiter = SlidingWindowRateLimiter()
wechat_bind_limiter = SlidingWindowRateLimiter()
