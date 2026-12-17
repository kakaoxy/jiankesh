"""回款导入共享常量与错误码（054）。"""

from app.schemas.finance_imports import FinanceImportCaliber

MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024
MAX_IMPORT_ROWS = 2000
MAX_CANDIDATES = 50
MAX_IMPORT_BATCHES = 20

CALIBER_LABELS: dict[str, str] = {
    "company_pub": "对公",
    "company_pri": "对私",
    "company_sub": "对公补贴",
    "stage": "阶段政策",
    "special": "特别政策",
}
CALIBER_ITEM_NAMES: dict[str, str] = {
    "company_pub": "对公积分",
    "company_pri": "对私积分",
    "company_sub": "对公补贴",
    "stage": "阶段政策",
    "special": "特别政策",
}

BATCH_STATUS_LABELS: dict[str, str] = {
    "pending_parse": "待解析",
    "parsing": "解析中",
    "parse_failed": "解析失败",
    "pending_review": "待核对",
    "partial_posted": "部分入账",
    "posted": "已入账",
    "closed": "已关闭",
    "cancelled": "已取消",
}
ROW_STATUS_LABELS: dict[str, str] = {
    "ready": "可确认",
    "exception": "异常",
    "posted": "已入账",
    "voided": "已作废",
}
DATA_ISSUE_LABELS: dict[str, str] = {
    "client_invalid": "主贷人异常",
    "branch_invalid": "银行支行异常",
    "loan_amount_invalid": "商贷金额异常",
    "settlement_amount_invalid": "结算金额异常",
    "date_invalid": "日期异常",
    "date_future": "日期晚于今天",
}
EXCEPTION_LABELS: dict[str, str] = {
    **DATA_ISSUE_LABELS,
    "branch_unresolved": "支行无法解析",
    "branch_ambiguous": "支行重名",
    "no_candidate": "未匹配",
    "multiple_candidates": "命中多单",
    "duplicate_in_batch": "疑似重复",
    "not_disbursed": "订单未放款",
    "no_outstanding": "无该口径未结项",
    "loan_amount_mismatch": "商贷金额不符",
    "settlement_amount_mismatch": "金额不符",
    "order_unavailable": "匹配订单失效",
    "same_item_conflict": "同批争用同一结算项",
}

CODE_BATCH_NOT_FOUND = 40410
CODE_ROW_NOT_FOUND = 40411
CODE_NOT_PARSED = 40950
CODE_BATCH_CLOSED = 40951
CODE_RETRY_NOT_ALLOWED = 40952
CODE_STALE = 40953
CODE_READ_ONLY = 40954
CODE_CONFLICT = 40955
CODE_ROW_POSTED = 40956
CODE_FILE_INVALID = 42260
CODE_CANDIDATE_INVALID = 42263
CODE_NO_EXCEPTIONS = 42264

MSG_BATCH_NOT_FOUND = "回款导入批次不存在"
MSG_ROW_NOT_FOUND = "回款导入明细不存在"
MSG_NOT_PARSED = "批次尚未解析完成，请稍候重试"
MSG_BATCH_CLOSED = "本批已关闭，不可继续操作"
MSG_RETRY_NOT_ALLOWED = "仅解析失败的批次可重新解析"
MSG_STALE = "可入账数据已发生变化，请刷新后重试"
MSG_READ_ONLY = "历史批次只读，不可操作"
MSG_CONFLICT = "可确认行存在冲突，请整批刷新后重试"
MSG_ROW_POSTED = "该行已入账，不可再次人工匹配"
MSG_FILE_INVALID = "仅支持有效的 .xlsx 文件，单文件不超过 10MB"
MSG_FILE_EMPTY = "上传文件不能为空"
MSG_CANDIDATE_INVALID = "该订单不可人工匹配：需已放款且在本批口径下仍有未结项"
MSG_NO_EXCEPTIONS = "当前没有可下载的异常明细"

SIDE_ORDER: tuple[str, ...] = ("company_pub", "company_pri", "company_sub", "stage", "special")


def caliber_label(caliber: str) -> str:
    return CALIBER_LABELS.get(caliber, caliber)


def is_caliber(value: str) -> bool:
    return value in CALIBER_LABELS


__all__ = [
    "CALIBER_ITEM_NAMES",
    "CALIBER_LABELS",
    "CODE_BATCH_CLOSED",
    "CODE_BATCH_NOT_FOUND",
    "CODE_CANDIDATE_INVALID",
    "CODE_CONFLICT",
    "CODE_FILE_INVALID",
    "CODE_NOT_PARSED",
    "CODE_NO_EXCEPTIONS",
    "CODE_READ_ONLY",
    "CODE_RETRY_NOT_ALLOWED",
    "CODE_ROW_POSTED",
    "CODE_ROW_NOT_FOUND",
    "CODE_STALE",
    "DATA_ISSUE_LABELS",
    "EXCEPTION_LABELS",
    "MAX_CANDIDATES",
    "MAX_IMPORT_BATCHES",
    "MAX_IMPORT_FILE_BYTES",
    "MAX_IMPORT_ROWS",
    "MSG_BATCH_CLOSED",
    "MSG_BATCH_NOT_FOUND",
    "MSG_CANDIDATE_INVALID",
    "MSG_CONFLICT",
    "MSG_FILE_EMPTY",
    "MSG_FILE_INVALID",
    "MSG_NO_EXCEPTIONS",
    "MSG_NOT_PARSED",
    "MSG_READ_ONLY",
    "MSG_RETRY_NOT_ALLOWED",
    "MSG_ROW_POSTED",
    "MSG_ROW_NOT_FOUND",
    "MSG_STALE",
    "ROW_STATUS_LABELS",
    "SIDE_ORDER",
    "FinanceImportCaliber",
    "caliber_label",
    "is_caliber",
]
