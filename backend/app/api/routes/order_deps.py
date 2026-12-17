"""按揭订单路由的权限依赖常量：按接口动作复用现有权限键，路由只声明不查库。"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.core.db import get_db

DbDep = Annotated[Session, Depends(get_db)]

CREATE = [Depends(require_permission("order.appointment.create"))]
DISPATCH = [Depends(require_permission("order.dispatch.update"))]
CASE_UPDATE = [Depends(require_permission("order.case.update"))]
APPOINTMENT_UPDATE = [Depends(require_permission("order.appointment.update"))]
APPOINTMENT_VIEW = [Depends(require_permission("order.appointment.view"))]
# 销售人候选：报单、派单、签单都需要读取，不能只依赖报单权限。
SALES_OPTIONS = [
    Depends(
        require_permission(
            "order.appointment.create",
            "order.dispatch.update",
            "order.case.update",
            "order.sales_allocation.update",
        )
    )
]
# 跟单人/接待人候选：派单、签单确认等跟单办理角色可读。
FOLLOW_UP_OPTIONS = [Depends(require_permission("order.dispatch.view", "order.case.update"))]
SALES_ALLOCATION_UPDATE = [Depends(require_permission("order.sales_allocation.update"))]
# 资料上传：跟单/办理角色，或本人补传；服务层再校验订单归属与阶段（D20）。
ATTACHMENT_UPLOAD = [
    Depends(
        require_permission(
            "order.case.update", "order.appointment.create", "order.appointment.update"
        )
    )
]
# 过户文件写操作（D20）：跟单办理权限，或销售本人已批/已放款单的 appointment.update。
TRANSFER_WRITE = [Depends(require_permission("order.case.update", "order.appointment.update"))]
