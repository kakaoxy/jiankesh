"""合同工具文件目录接口契约（060 §3.1）：只读目录与下载响应模型。"""

from pydantic import BaseModel


class ContractToolFileResponse(BaseModel):
    id: str
    name: str
    download_name: str
    ext: str
    enabled: bool
    size_bytes: int | None
    download_url: str | None


class ContractToolFileGroupResponse(BaseModel):
    id: str
    title: str
    description: str
    items: list[ContractToolFileResponse]


class ContractToolFileCatalogResponse(BaseModel):
    groups: list[ContractToolFileGroupResponse]
    total_count: int
    downloadable_count: int
