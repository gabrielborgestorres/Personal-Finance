"""Manual monthly income and the authoritative period split."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import AppConfig
from app.models import IncomeSource, LedgerPeriod, SettlementSnapshot
from app.schemas import IncomeAllocation, IncomePerson, IncomeReceiptOut, IncomeSourceOut, IncomeSummary

ZERO = Decimal("0.00")
HALF = Decimal("0.5")


@dataclass(frozen=True)
class Basis:
    strategy: Literal["salary_proportional", "equal_50_50"] | None
    ratio: Decimal | None
    status: Literal["equal", "missing", "both_zero", "confirm_zero", "provisional", "confirmed", "historical"]
    historical: bool = False
    primary_income: Decimal | None = None
    total_income: Decimal | None = None

    def to_out(self) -> IncomeAllocation:
        return IncomeAllocation(
            strategy=self.strategy,
            primary_ratio=self.ratio,
            secondary_ratio=1 - self.ratio if self.ratio is not None else None,
            status=self.status,
        )


def sources_for(db: Session, period_key: str) -> list[IncomeSource]:
    return list(db.scalars(
        select(IncomeSource)
        .where(IncomeSource.period_key == period_key)
        .options(selectinload(IncomeSource.receipts))
        .order_by(IncomeSource.name, IncomeSource.id)
    ))


def resolve(
    db: Session, config: AppConfig, period_key: str, *, sources: list[IncomeSource] | None = None
) -> Basis:
    period = db.get(LedgerPeriod, period_key)
    if period is not None and period.is_closed:
        snapshot = db.get(SettlementSnapshot, period_key)
        if snapshot is not None and snapshot.income_summary is not None:
            recorded = IncomeAllocation.model_validate(snapshot.income_summary["allocation"])
            return Basis(recorded.strategy, recorded.primary_ratio, "historical", historical=True)
        return Basis(None, None, "historical", historical=True)

    strategy = config.settlement.split_strategy
    if strategy == "equal_50_50":
        return Basis(strategy, HALF, "equal")
    if sources is None:
        sources = sources_for(db, period_key)
    totals = actual_by_person(sources, config)
    primary = totals[config.primary_user_id]
    secondary = totals[config.secondary_user_id]
    if primary is None or secondary is None:
        return Basis(strategy, None, "missing")
    if primary + secondary == 0:
        return Basis(strategy, None, "both_zero")
    confirmed = bool(period and period.income_confirmed)
    if (primary == 0 or secondary == 0) and not confirmed:
        return Basis(strategy, None, "confirm_zero")
    total = primary + secondary
    return Basis(
        strategy, primary / total, "confirmed" if confirmed else "provisional",
        primary_income=primary, total_income=total,
    )


def actual_by_person(sources: list[IncomeSource], config: AppConfig) -> dict[str, Decimal | None]:
    totals: dict[str, Decimal | None] = dict.fromkeys(config.user_ids)
    for source in sources:
        if source.user_id in totals and source.receipts:
            totals[source.user_id] = (totals[source.user_id] or ZERO) + sum(
                (receipt.amount for receipt in source.receipts), ZERO
            )
    return totals


def source_out(source: IncomeSource) -> IncomeSourceOut:
    actual = sum((rcpt.amount for rcpt in source.receipts), ZERO) if source.receipts else None
    return IncomeSourceOut(
        id=source.id,
        user_id=source.user_id,
        name=source.name,
        notes=source.notes,
        expected=source.expected,
        actual=actual,
        outstanding=max(source.expected - (actual or ZERO), ZERO) if source.expected is not None else None,
        receipts=[IncomeReceiptOut.model_validate(rcpt) for rcpt in source.receipts],
    )


def sum_complete(values: list[Decimal | None]) -> Decimal | None:
    return sum((value for value in values if value is not None), ZERO) if None not in values else None


def summary(
    db: Session, config: AppConfig, period_key: str, *, include_sources: bool = True
) -> IncomeSummary:
    from app.services import settlement

    period = db.get(LedgerPeriod, period_key)
    snapshot = db.get(SettlementSnapshot, period_key) if period is not None else None
    recorded = snapshot.income_summary if snapshot is not None else None
    if period is not None and period.is_closed and recorded is not None:
        result = IncomeSummary.model_validate(recorded)
        result.sources = result.sources if include_sources else []
        return result

    sources = sources_for(db, period_key)
    basis = resolve(db, config, period_key, sources=sources)
    source_values = [source_out(source) for source in sources]
    actuals = actual_by_person(sources, config)
    person_expenses = {
        user_id: {"personal": ZERO, "shared": ZERO}
        for user_id in config.user_ids
    }
    household_expenses = ZERO
    for record in settlement.attributed_expenses(db, period_key, config, basis):
        if record.is_shared and record.primary is None:
            for amounts in person_expenses.values():
                amounts["shared"] = None
        else:
            key = "shared" if record.is_shared else "personal"
            for user_id, share in zip(config.user_ids, (record.primary, record.secondary), strict=True):
                current = person_expenses[user_id][key]
                if current is not None and share is not None:
                    person_expenses[user_id][key] = current + share
        household_expenses += record.amount

    people = []
    for user_id in config.user_ids:
        member_sources = [source for source in source_values if source.user_id == user_id]
        actual = actuals[user_id]
        expected = sum_complete([source.expected for source in member_sources]) if member_sources else None
        outstanding = sum_complete([source.outstanding for source in member_sources]) if member_sources else None
        personal = person_expenses[user_id]["personal"]
        shared = person_expenses[user_id]["shared"]
        expenses = sum_complete([personal, shared])
        net = actual - expenses if actual is not None and expenses is not None else None
        people.append(IncomePerson(
            user_id=user_id, expected=expected, actual=actual, outstanding=outstanding,
            personal_expenses=personal, shared_expenses=shared, attributed_expenses=expenses, result=net,
            savings_rate=net / actual * 100 if net is not None and actual else None,
        ))

    actual = sum_complete([person.actual for person in people])
    return IncomeSummary(
        period_key=period_key,
        is_closed=bool(period and period.is_closed),
        allocation=basis.to_out(),
        people=people,
        expected=sum_complete([person.expected for person in people]),
        actual=actual,
        outstanding=sum_complete([person.outstanding for person in people]),
        attributed_expenses=household_expenses,
        result=actual - household_expenses if actual is not None else None,
        sources=source_values if include_sources else [],
        recorded_at=snapshot.snapshot_at if snapshot is not None else None,
    )
