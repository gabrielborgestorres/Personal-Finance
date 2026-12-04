"""Deterministic readers for Nubank credit-card exports in Brazilian reais."""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Any

from app.config import AppConfig
from app.services.parsers.amounts import find_foreign_spend, quantize
from app.services.parsers.base import (
    ParsedStatement,
    ParsedTransaction,
    ParseError,
    StatementDocument,
    StatementMetadata,
)
from app.services.parsers.columns import clean_cell, normalise_header
from app.services.parsers.dates import parse_date
from app.services.parsers.metadata import fill_gaps

MONTHS = {name: number for number, name in enumerate("JAN FEV MAR ABR MAI JUN JUL AGO SET OUT NOV DEZ".split(), 1)}
_DAY_MONTH = rf"\d{{1,2}} (?:{'|'.join(MONTHS)})"
_STATEMENT = re.compile(
    rf"^FATURA (?P<due>{_DAY_MONTH} \d{{4}}) EMISS[ÃA]O E ENVIO (?P<issued>{_DAY_MONTH} \d{{4}})$",
    re.IGNORECASE | re.MULTILINE,
)
_PERIOD = re.compile(
    rf"^TRANSA[CÇ][ÕO]ES DE (?P<start>{_DAY_MONTH}) A (?P<end>{_DAY_MONTH})$",
    re.IGNORECASE | re.MULTILINE,
)
_DATED_LINE = re.compile(rf"^{_DAY_MONTH}\b", re.IGNORECASE)
_BRL_NUMBER = r"(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}"
_PDF_ROW = re.compile(
    rf"^(?P<day>{_DAY_MONTH}) (?P<description>.+?)\s+(?P<sign>[-−–])?\s*R\$\s*(?P<amount>{_BRL_NUMBER})$",
    re.IGNORECASE,
)
_CSV_AMOUNT = re.compile(rf"(?P<sign>[-−–+])?\s*(?P<amount>{_BRL_NUMBER}|\d+(?:\.\d{{1,2}})?)")
_CARD_PREFIX = re.compile(r"^[•●·*]{2,}\s*(?P<last4>\d{4})\s+")
_PAYMENT = re.compile(rf"^(?:pagamento recebido|pagamento em {_DAY_MONTH})$", re.IGNORECASE)

_CURRENCY_MESSAGE = "Para importar uma fatura do Nubank, a moeda base do Settl precisa ser BRL."


def is_nubank(institution: str | None) -> bool:
    return (institution or "").strip().casefold() in {"nubank", "nu", "nu pagamentos"}


def _institution(config: AppConfig, detected: str | None) -> str:
    if is_nubank(detected):
        return detected or "Nubank"
    names = {account.institution for account in config.accounts if is_nubank(account.institution)}
    return next(iter(names)) if len(names) == 1 else "Nubank"


def _brl_only(config: AppConfig) -> None:
    if config.app.base_currency != "BRL":
        raise ParseError(_CURRENCY_MESSAGE)


def _date(token: str, *, period_end: date | None = None) -> date | None:
    day, month, *year = token.upper().split()
    value = f"{day}/{MONTHS[month]}"
    if year:
        value += f"/{year[0]}"
    return parse_date(value, period_end=period_end)


def _amount(token: str, sign: str | None) -> Decimal:
    canonical = token.replace(".", "").replace(",", ".") if "," in token else token
    magnitude = quantize(Decimal(canonical))
    return magnitude if magnitude == 0 or sign in {"-", "−", "–"} else -magnitude


def _transaction(txn_date: date, description: str, amount: Decimal, card_last4: str | None = None) -> ParsedTransaction:
    return ParsedTransaction(
        date=txn_date,
        raw_text=description,
        amount=amount,
        card_last4=card_last4,
        is_card_payment=amount > 0 and bool(_PAYMENT.fullmatch(description)),
    )


def parse_card_csv(
    header: list[Any],
    rows: list[list[Any]],
    config: AppConfig,
    meta: StatementMetadata,
    institution: str | None,
) -> ParsedStatement | None:
    """Recognise the card CSV by its header and the file or selected bank."""
    if [normalise_header(cell) for cell in header] != ["date", "title", "amount"]:
        return None
    if not is_nubank(institution) and not is_nubank(meta.institution):
        return None

    _brl_only(config)
    meta.institution = _institution(config, institution if is_nubank(institution) else meta.institution)
    transactions: list[ParsedTransaction] = []
    for row in rows:
        if len(row) != 3:
            raise ParseError("A fatura CSV do Nubank tem uma linha com colunas inválidas.")
        raw_date, description, raw_amount = map(clean_cell, row)
        txn_date = parse_date(raw_date)
        amount = _CSV_AMOUNT.fullmatch(raw_amount)
        if txn_date is None or not description or amount is None:
            raise ParseError("A fatura CSV do Nubank tem uma linha sem data, descrição ou valor válido.")
        transactions.append(_transaction(txn_date, description, _amount(amount["amount"], amount["sign"])))
    if not transactions:
        raise ParseError("A fatura CSV do Nubank está sem lançamentos.")

    fill_gaps(meta, transactions, hint="credit")
    meta.account_type_hint = "credit"
    return ParsedStatement(metadata=meta, transactions=transactions, parser_name="nubank_csv")


def parse_card_pdf(doc: StatementDocument, config: AppConfig, detected: StatementMetadata) -> ParsedStatement | None:
    """Read only the transaction section, ignoring totals, payment slips and disclosures."""
    if not is_nubank(detected.institution) and not re.search(r"\b(?:nubank|nu pagamentos)\b", doc.full_text, re.I):
        return None
    pages = ["\n".join(" ".join(line.split()) for line in page.splitlines()) for page in doc.text_pages]
    statement = next((match for page in pages if (match := _STATEMENT.search(page))), None)
    sections = [(page, section) for page in pages if (section := _PERIOD.search(page))]
    if statement is None or not sections:
        return None

    _brl_only(config)
    issue_date = _date(statement["issued"])
    if issue_date is None:
        raise ParseError("A data de emissão da fatura do Nubank é inválida.")
    first_section = sections[0][1]
    period_end = _date(first_section["end"], period_end=issue_date)
    period_start = _date(first_section["start"], period_end=period_end)
    if period_start is None or period_end is None or not period_start <= period_end <= issue_date:
        raise ParseError("O período da fatura do Nubank é inválido.")

    transactions: list[ParsedTransaction] = []
    for page, section in sections:
        current: ParsedTransaction | None = None
        for line in page[section.end() :].splitlines():
            if row := _PDF_ROW.fullmatch(line):
                txn_date = _date(row["day"], period_end=period_end)
                if txn_date is None or not period_start <= txn_date <= period_end:
                    raise ParseError("A fatura do Nubank tem um lançamento com data fora do período.")
                card = _CARD_PREFIX.match(row["description"])
                description = row["description"][card.end() :] if card else row["description"]
                current = _transaction(
                    txn_date, description, _amount(row["amount"], row["sign"]), card["last4"] if card else None
                )
                transactions.append(current)
            elif _DATED_LINE.match(line):
                raise ParseError("Há um lançamento do Nubank que não pôde ser lido no PDF. Experimente importar o CSV.")
            elif current and line.startswith("BRL ") and (foreign := find_foreign_spend(line, "BRL")):
                current.foreign_amount = foreign[2].amount
                current.foreign_currency = foreign[2].currency
    if not transactions:
        raise ParseError("A fatura do Nubank não contém lançamentos legíveis. Experimente importar o CSV.")

    cards = {row.card_last4 for row in transactions if row.card_last4}
    last4 = next(iter(cards)) if len(cards) == 1 else None
    meta = StatementMetadata(
        institution=_institution(config, detected.institution),
        account_last4=last4,
        closing_date=issue_date,
        period_start=period_start,
        period_end=period_end,
        account_type_hint="credit",
    )
    return ParsedStatement(metadata=meta, transactions=transactions, parser_name="nubank_pdf")
