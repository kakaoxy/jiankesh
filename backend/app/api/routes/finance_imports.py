"""回款导入路由（053/054）：只做参数/权限/响应转换，业务在 services.finance.imports。"""

from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import CurrentUserDep, require_permission
from app.core.db import get_db
from app.schemas.finance_imports import (
    FinanceImportBatchDetail,
    FinanceImportCaliber,
    FinanceImportCandidateListResponse,
    FinanceImportConfirmRequest,
    FinanceImportListResponse,
    FinanceImportMatchRequest,
)
from app.services.finance.export import XLSX_MEDIA_TYPE, ExportFile
from app.services.finance.imports import (
    build_import_error_report,
    build_import_template,
    close_import_batch,
    confirm_import_batch,
    create_import_batch,
    get_import_batch_detail,
    list_import_batches,
    list_import_candidates,
    manual_match_import_row,
    retry_import_batch,
    run_import_parse,
    update_import_voucher,
)

router = APIRouter(
    prefix="/finance/imports",
    tags=["finance"],
    dependencies=[Depends(require_permission("finance.order.view"))],
)

_XLSX_RESPONSES = {
    200: {
        "description": "xlsx 文件",
        "content": {XLSX_MEDIA_TYPE: {"schema": {"type": "string", "format": "binary"}}},
    }
}


def _file_response(file: ExportFile) -> Response:
    return Response(
        content=file.content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": file.content_disposition},
    )


@router.get("/template", response_class=Response, responses=_XLSX_RESPONSES)
def download_import_template() -> Response:
    return _file_response(build_import_template())


@router.get("", response_model=FinanceImportListResponse)
def get_import_batches(db: Annotated[Session, Depends(get_db)]) -> FinanceImportListResponse:
    return list_import_batches(db)


@router.post(
    "",
    response_model=FinanceImportBatchDetail,
    status_code=status.HTTP_202_ACCEPTED,
)
def upload_import_batch(
    request: Request,
    current: CurrentUserDep,
    background_tasks: BackgroundTasks,
    db: Annotated[Session, Depends(get_db)],
    caliber: Annotated[FinanceImportCaliber, Form()],
    file: Annotated[UploadFile | None, File()] = None,
) -> FinanceImportBatchDetail:
    detail = create_import_batch(db, current, request, file=file, caliber=caliber)
    background_tasks.add_task(run_import_parse, detail.id, detail.parse_attempt)
    return detail


@router.get("/{batch_id}", response_model=FinanceImportBatchDetail)
def get_import_batch(
    batch_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> FinanceImportBatchDetail:
    return get_import_batch_detail(db, batch_id)


@router.post(
    "/{batch_id}/retry",
    response_model=FinanceImportBatchDetail,
    status_code=status.HTTP_202_ACCEPTED,
)
def retry_import(
    batch_id: int,
    request: Request,
    current: CurrentUserDep,
    background_tasks: BackgroundTasks,
    db: Annotated[Session, Depends(get_db)],
) -> FinanceImportBatchDetail:
    detail = retry_import_batch(db, current, request, batch_id)
    background_tasks.add_task(run_import_parse, detail.id, detail.parse_attempt)
    return detail


@router.get("/{batch_id}/candidates", response_model=FinanceImportCandidateListResponse)
def get_import_candidates(
    batch_id: int,
    db: Annotated[Session, Depends(get_db)],
    q: Annotated[str | None, Query(max_length=64)] = None,
) -> FinanceImportCandidateListResponse:
    return list_import_candidates(db, batch_id, q)


@router.post("/{batch_id}/rows/{row_id}/match", response_model=FinanceImportBatchDetail)
def match_import_row(
    batch_id: int,
    row_id: int,
    request: Request,
    current: CurrentUserDep,
    payload: FinanceImportMatchRequest,
    db: Annotated[Session, Depends(get_db)],
) -> FinanceImportBatchDetail:
    return manual_match_import_row(db, current, request, batch_id, row_id, payload)


@router.post("/{batch_id}/confirm", response_model=FinanceImportBatchDetail)
def confirm_import(
    batch_id: int,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
    payload: FinanceImportConfirmRequest | None = None,
) -> FinanceImportBatchDetail:
    return confirm_import_batch(db, current, request, batch_id, payload)


@router.post("/{batch_id}/voucher", response_model=FinanceImportBatchDetail)
def upload_import_voucher(
    batch_id: int,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
    voucher: Annotated[UploadFile | None, File()] = None,
) -> FinanceImportBatchDetail:
    return update_import_voucher(db, current, request, batch_id, voucher)


@router.post("/{batch_id}/close", response_model=FinanceImportBatchDetail)
def close_import(
    batch_id: int,
    request: Request,
    current: CurrentUserDep,
    db: Annotated[Session, Depends(get_db)],
) -> FinanceImportBatchDetail:
    return close_import_batch(db, current, request, batch_id)


@router.get("/{batch_id}/errors", response_class=Response, responses=_XLSX_RESPONSES)
def download_import_errors(
    batch_id: int,
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    return _file_response(build_import_error_report(db, batch_id))
