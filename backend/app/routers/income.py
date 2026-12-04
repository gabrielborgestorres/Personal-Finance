from __future__ import annotations

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.auth import require_any_role
from app.config import AppConfig
from app.database import get_db
from app.deps import get_effective_config
from app.models import IncomeReceipt, IncomeSource, LedgerPeriod
from app.schemas import (
    IncomeAllocation,
    IncomeReceiptIn,
    IncomeReceiptOut,
    IncomeSourceIn,
    IncomeSourceOut,
    IncomeSummary,
)
from app.services import income
from app.services.periods import delete_if_unreferenced, ensure_open, listed_periods, period_bounds, period_key_for

router = APIRouter(prefix="/income", tags=["income"], dependencies=[Depends(require_any_role)])


def _validate_month(key: str) -> None:
    try:
        period_bounds(key)
    except ValueError as exc:
        raise HTTPException(422, "period must be YYYY-MM") from exc


def _open_month(db: Session, key: str) -> LedgerPeriod:
    _validate_month(key)
    return ensure_open(db, key)


def _source(db: Session, key: str, source_id: UUID) -> IncomeSource:
    source = db.get(IncomeSource, source_id)
    if source is None or source.period_key != key:
        raise HTTPException(404, "Income source not found")
    return source


def _receipt(db: Session, source: IncomeSource, receipt_id: UUID) -> IncomeReceipt:
    receipt = db.get(IncomeReceipt, receipt_id)
    if receipt is None or receipt.source_id != source.id:
        raise HTTPException(404, "Income receipt not found")
    return receipt


def _source_fields(body: IncomeSourceIn, config: AppConfig) -> dict:
    if body.user_id not in config.user_ids:
        raise HTTPException(422, "Choose a household member")
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Enter a source name")
    return {**body.model_dump(), "name": name, "notes": (body.notes or "").strip() or None}


def _validate_receipt(key: str, body: IncomeReceiptIn) -> None:
    if period_key_for(body.received_on) != key or body.received_on > date.today():
        raise HTTPException(422, "Enter a receipt date in this month, on or before today")


@router.get("/history", response_model=list[IncomeSummary])
def history(
    start: str | None = Query(default=None),
    end: str | None = Query(default=None),
    db: Session = Depends(get_db),
    config: AppConfig = Depends(get_effective_config),
) -> list[IncomeSummary]:
    for key in (start, end):
        if key is not None:
            _validate_month(key)
    if start and end and start > end:
        raise HTTPException(422, "End month must be on or after the start month")
    return [
        income.summary(db, config, key, include_sources=False)
        for period in listed_periods(db)
        if (key := period.period_key) and (start is None or start <= key) and (end is None or key <= end)
    ]


@router.get("/{key}", response_model=IncomeSummary)
def detail(
    key: str, db: Session = Depends(get_db), config: AppConfig = Depends(get_effective_config)
) -> IncomeSummary:
    _validate_month(key)
    return income.summary(db, config, key)


@router.post("/{key}/sources", response_model=IncomeSourceOut, status_code=status.HTTP_201_CREATED)
def add_source(
    key: str, body: IncomeSourceIn, db: Session = Depends(get_db), config: AppConfig = Depends(get_effective_config)
) -> IncomeSourceOut:
    _open_month(db, key)
    source = IncomeSource(period_key=key, **_source_fields(body, config))
    db.add(source)
    db.flush()
    result = income.source_out(source)
    db.commit()
    return result


@router.put("/{key}/sources/{source_id}", response_model=IncomeSourceOut)
def change_source(
    key: str, source_id: UUID, body: IncomeSourceIn, db: Session = Depends(get_db),
    config: AppConfig = Depends(get_effective_config),
) -> IncomeSourceOut:
    period = _open_month(db, key)
    source = _source(db, key, source_id)
    if source.user_id != body.user_id and source.receipts:
        period.income_confirmed = False
    for field, value in _source_fields(body, config).items():
        setattr(source, field, value)
    result = income.source_out(source)
    db.commit()
    return result


@router.delete("/{key}/sources/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_source(key: str, source_id: UUID, db: Session = Depends(get_db)) -> Response:
    period = _open_month(db, key)
    source = _source(db, key, source_id)
    if source.receipts:
        period.income_confirmed = False
    db.delete(source)
    delete_if_unreferenced(db, key)
    db.commit()
    return Response(status_code=204)


@router.post(
    "/{key}/sources/{source_id}/receipts", response_model=IncomeReceiptOut, status_code=status.HTTP_201_CREATED
)
def add_receipt(
    key: str, source_id: UUID, body: IncomeReceiptIn, db: Session = Depends(get_db)
) -> IncomeReceipt:
    return _record_receipt(key, source_id, body, db)


@router.post(
    "/{key}/sources/{source_id}/confirm", response_model=IncomeReceiptOut, status_code=status.HTTP_201_CREATED
)
def confirm_source(
    key: str, source_id: UUID, body: IncomeReceiptIn, db: Session = Depends(get_db)
) -> IncomeReceipt:
    return _record_receipt(key, source_id, body, db, first=True)


def _record_receipt(
    key: str, source_id: UUID, body: IncomeReceiptIn, db: Session, *, first: bool = False
) -> IncomeReceipt:
    # The month lock serializes receipt writes from both members and period closing.
    period = _open_month(db, key)
    source = _source(db, key, source_id)
    _validate_receipt(key, body)
    if first and source.receipts:
        raise HTTPException(409, "Este recebimento já foi confirmado. Atualize a lista para editar o valor recebido.")
    receipt = IncomeReceipt(source_id=source.id, **body.model_dump())
    db.add(receipt)
    period.income_confirmed = False
    db.commit()
    return receipt


@router.put("/{key}/sources/{source_id}/receipts/{receipt_id}", response_model=IncomeReceiptOut)
def change_receipt(
    key: str, source_id: UUID, receipt_id: UUID, body: IncomeReceiptIn, db: Session = Depends(get_db)
) -> IncomeReceipt:
    period = _open_month(db, key)
    receipt = _receipt(db, _source(db, key, source_id), receipt_id)
    _validate_receipt(key, body)
    if receipt.amount != body.amount:
        period.income_confirmed = False
    receipt.amount = body.amount
    receipt.received_on = body.received_on
    db.commit()
    return receipt


@router.delete("/{key}/sources/{source_id}/receipts/{receipt_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_receipt(key: str, source_id: UUID, receipt_id: UUID, db: Session = Depends(get_db)) -> Response:
    period = _open_month(db, key)
    db.delete(_receipt(db, _source(db, key, source_id), receipt_id))
    period.income_confirmed = False
    db.commit()
    return Response(status_code=204)


@router.post("/{key}/confirm", response_model=IncomeAllocation)
def confirm(
    key: str, db: Session = Depends(get_db), config: AppConfig = Depends(get_effective_config)
) -> IncomeAllocation:
    period = _open_month(db, key)
    basis = income.resolve(db, config, key)
    if basis.status in {"missing", "both_zero"}:
        raise HTTPException(409, "Record actual income for both members and a positive combined amount")
    period.income_confirmed = True
    result = income.resolve(db, config, key).to_out()
    db.commit()
    return result
