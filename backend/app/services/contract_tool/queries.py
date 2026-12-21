"""合同工具只读查询与下载定位（060 §3）：不查库、不写审计、不落盘。"""

from __future__ import annotations

import os
import stat
from dataclasses import dataclass
from pathlib import Path

from app.core.errors import AppError
from app.schemas.contract_tool import (
    ContractToolFileCatalogResponse,
    ContractToolFileGroupResponse,
    ContractToolFileResponse,
)
from app.services.contract_tool import catalog

# 060 约定的 40431 已被工作台报单人分组（services/workbench/groups.py）占用，顺延取未使用的 40432。
CODE_FILE_NOT_FOUND = 40432
MSG_FILE_NOT_FOUND = "文件不存在或暂未提供"
DOWNLOAD_URL_PREFIX = "/api/v1/contract-tool/files"


@dataclass(frozen=True, slots=True)
class ContractToolDownload:
    path: Path
    stat: os.stat_result
    spec: catalog.ContractToolFileSpec
    media_type: str


def _file_not_found() -> AppError:
    return AppError(MSG_FILE_NOT_FOUND, code=CODE_FILE_NOT_FOUND, status_code=404)


def _resource_path(stored_name: str) -> Path | None:
    """仅接受资源目录内的单文件名，拒绝绝对路径、分隔符与越界路径。"""
    if not stored_name or stored_name in {".", ".."}:
        return None
    if "/" in stored_name or "\\" in stored_name:
        return None
    base = catalog.RESOURCE_DIR.resolve()
    path = (base / stored_name).resolve()
    if not path.is_relative_to(base):
        return None
    return path


def _file_size(spec: catalog.ContractToolFileSpec) -> int:
    """启用项按实际资源文件 stat 取大小；缺失直接抛错，不伪造大小。"""
    if spec.stored_name is None:
        raise RuntimeError(f"合同工具资源缺失：{spec.id}")
    path = _resource_path(spec.stored_name)
    if path is None or not path.is_file():
        raise RuntimeError(f"合同工具资源缺失：{spec.id}")
    return path.stat().st_size


def get_file_catalog() -> ContractToolFileCatalogResponse:
    """返回 4 组 49 项只读目录；计数由目录计算，不写死常量。"""
    groups = [
        ContractToolFileGroupResponse(
            id=group.id,
            title=group.title,
            description=group.description,
            items=[
                ContractToolFileResponse(
                    id=spec.id,
                    name=spec.name,
                    download_name=spec.download_name,
                    ext=spec.ext,
                    enabled=spec.enabled,
                    size_bytes=_file_size(spec) if spec.enabled else None,
                    download_url=(
                        f"{DOWNLOAD_URL_PREFIX}/{spec.id}/download" if spec.enabled else None
                    ),
                )
                for spec in group.items
            ],
        )
        for group in catalog.FILE_GROUPS
    ]
    total_count = sum(len(group.items) for group in groups)
    downloadable_count = sum(1 for group in groups for item in group.items if item.enabled)
    return ContractToolFileCatalogResponse(
        groups=groups,
        total_count=total_count,
        downloadable_count=downloadable_count,
    )


def locate_download(file_id: str) -> ContractToolDownload:
    """按目录 id 白名单定位可下载资源；未知 / 禁用 / 越界 / 缺失统一 404。"""
    spec = catalog.get_file_spec(file_id)
    if spec is None or not spec.enabled or spec.stored_name is None:
        raise _file_not_found()
    path = _resource_path(spec.stored_name)
    if path is None:
        raise _file_not_found()
    try:
        file_stat = path.stat()
    except OSError:
        raise _file_not_found() from None
    if not stat.S_ISREG(file_stat.st_mode):
        raise _file_not_found()
    media_type = catalog.CONTENT_TYPES.get(spec.ext)
    if media_type is None:
        raise RuntimeError(f"合同工具文件类型未配置：{spec.id}")
    return ContractToolDownload(path=path, stat=file_stat, spec=spec, media_type=media_type)
