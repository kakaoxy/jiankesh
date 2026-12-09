"""订单资料归档唯一目录：阶段、分类、中文名与阶段可用分类。

`AttachmentStage` / `AttachmentCategory` 同时作为 OpenAPI 枚举来源；
服务层用这里的矩阵校验“阶段 × 分类”，禁止在路由或组件里另写一份。
"""

from typing import Literal, get_args

AttachmentStage = Literal["dispatch", "sign", "approval", "disbursed", "done", "unknown"]
AttachmentCategory = Literal[
    "id_card",
    "property",
    "property_survey",
    "credit",
    "social_security",
    "other",
    "contract",
    "income_proof",
    "mortgage_application",
    "loan_contract",
    "receipt",
    "new_property",
    "mortgage_certificate",
    "release_property_survey",
]

ATTACHMENT_STAGE_ORDER: tuple[AttachmentStage, ...] = get_args(AttachmentStage)

ATTACHMENT_STAGE_LABELS: dict[AttachmentStage, str] = {
    "dispatch": "报单",
    "sign": "签单",
    "approval": "审批通过",
    "disbursed": "放款",
    "done": "完结",
    "unknown": "未分类",
}

ATTACHMENT_CATEGORY_LABELS: dict[AttachmentCategory, str] = {
    "id_card": "身份证",
    "property": "产证",
    "property_survey": "产调",
    "credit": "征信",
    "social_security": "交金信息",
    "other": "其他",
    "contract": "买卖合同",
    "income_proof": "收入证明",
    "mortgage_application": "登记证书",
    "loan_contract": "贷款合同",
    "receipt": "收件收据",
    "new_property": "新产证",
    "mortgage_certificate": "抵押证",
    "release_property_survey": "撤押产调",
}

_DISPATCH_CATEGORIES: tuple[AttachmentCategory, ...] = (
    "id_card",
    "property",
    "property_survey",
    "credit",
    "social_security",
    "other",
)
_SIGN_CATEGORIES: tuple[AttachmentCategory, ...] = ("contract", "income_proof", "other")
_APPROVAL_CATEGORIES: tuple[AttachmentCategory, ...] = (
    "mortgage_application",
    "loan_contract",
    "other",
)
_DISBURSED_CATEGORIES: tuple[AttachmentCategory, ...] = (
    "receipt",
    "new_property",
    "property_survey",
    "mortgage_certificate",
    "release_property_survey",
    "other",
)

ATTACHMENT_STAGE_CATEGORIES: dict[AttachmentStage, tuple[AttachmentCategory, ...]] = {
    "dispatch": _DISPATCH_CATEGORIES,
    "sign": _SIGN_CATEGORIES,
    "approval": _APPROVAL_CATEGORIES,
    "disbursed": _DISBURSED_CATEGORIES,
    "done": (),
    # 016 及更早版本的附件没有阶段；保留可读性，禁止再新增未分类资料。
    "unknown": get_args(AttachmentCategory),
}


def attachment_slot_error(stage: str, category: str) -> str | None:
    """返回“阶段 × 分类”不合法时的中文错误；合法返回 None。"""
    if stage not in ATTACHMENT_STAGE_ORDER:
        return "资料阶段不合法"
    if category not in get_args(AttachmentCategory):
        return "资料分类不合法"
    if stage == "done":
        return "完结订单只能查看资料，不能新增"
    if stage == "unknown":
        return "未分类资料只能查看，不能新增"
    allowed = ATTACHMENT_STAGE_CATEGORIES[stage]
    if category not in allowed:
        stage_label = ATTACHMENT_STAGE_LABELS[stage]
        category_label = ATTACHMENT_CATEGORY_LABELS.get(category, category)
        return f"{stage_label}阶段不支持上传“{category_label}”"
    return None
