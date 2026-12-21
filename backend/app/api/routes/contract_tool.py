"""合同工具文件目录与受控下载路由（060 §3）：只读，仅校验登录与已改初始密码。"""

from urllib.parse import quote

from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.api.deps import CurrentUserDep, require_password_changed
from app.schemas.contract_tool import ContractToolFileCatalogResponse
from app.services.contract_tool import queries as contract_tool_service
from app.services.contract_tool.catalog import ContractToolFileSpec

router = APIRouter(prefix="/contract-tool", tags=["contract-tool"])


def _content_disposition(spec: ContractToolFileSpec) -> str:
    """附件头：ASCII 安全兜底名 + RFC 5987 UTF-8 百分号编码的完整中文下载名。"""
    fallback = f"{spec.id}.{spec.ext.lower()}"
    encoded = quote(spec.download_name, safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"


@router.get("/files", response_model=ContractToolFileCatalogResponse)
def list_contract_tool_files(current: CurrentUserDep) -> ContractToolFileCatalogResponse:
    require_password_changed(current)
    return contract_tool_service.get_file_catalog()


@router.get(
    "/files/{file_id:path}/download",
    response_class=FileResponse,
    responses={
        200: {
            "description": "合同工具文件附件流",
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def download_contract_tool_file(
    file_id: str,
    current: CurrentUserDep,
) -> FileResponse:
    require_password_changed(current)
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
