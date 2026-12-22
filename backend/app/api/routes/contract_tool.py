"""合同工具文件目录与受控下载路由（060 §3、063）：只读，仅管理员与签约员角色可用。"""

from urllib.parse import quote

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from app.api.deps import CurrentUserDep, require_password_changed
from app.core.business_permissions import CONTRACT_SIGNER_ROLE_CODE
from app.core.errors import AppError
from app.schemas.contract_tool import ContractToolFileCatalogResponse
from app.services.auth import CurrentUser
from app.services.contract_tool import queries as contract_tool_service
from app.services.contract_tool.catalog import ContractToolFileSpec

router = APIRouter(prefix="/contract-tool", tags=["contract-tool"])


def require_contract_tool_access(current: CurrentUserDep) -> CurrentUser:
    """063：管理员恒可用，其余员工须持内置「签约员」角色；先拦截未改初始密码（40303）。"""
    require_password_changed(current)
    codes = current.role_codes
    if "admin" not in codes and CONTRACT_SIGNER_ROLE_CODE not in codes:
        raise AppError("合同工具仅对签约员角色开放", code=40301, status_code=403)
    return current


CONTRACT_TOOL_ACCESS = [Depends(require_contract_tool_access)]


def _content_disposition(spec: ContractToolFileSpec) -> str:
    """附件头：ASCII 安全兜底名 + RFC 5987 UTF-8 百分号编码的完整中文下载名。"""
    fallback = f"{spec.id}.{spec.ext.lower()}"
    encoded = quote(spec.download_name, safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"


@router.get(
    "/files",
    response_model=ContractToolFileCatalogResponse,
    dependencies=CONTRACT_TOOL_ACCESS,
)
def list_contract_tool_files() -> ContractToolFileCatalogResponse:
    return contract_tool_service.get_file_catalog()


@router.get(
    "/files/{file_id:path}/download",
    response_class=FileResponse,
    dependencies=CONTRACT_TOOL_ACCESS,
    responses={
        200: {
            "description": "合同工具文件附件流",
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def download_contract_tool_file(file_id: str) -> FileResponse:
    download = contract_tool_service.locate_download(file_id)
    headers = {
        "Content-Disposition": _content_disposition(download.spec),
        "Content-Length": str(download.stat.st_size),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    }
    return FileResponse(
        download.path,
        media_type=download.media_type,
        headers=headers,
        stat_result=download.stat,
    )
