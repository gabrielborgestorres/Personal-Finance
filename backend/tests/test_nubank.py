"""Synthetic credit-card exports. The bank's real files are never test fixtures."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from reportlab.pdfgen import canvas

from app.services.llm import NullLLMClient
from app.services.parsers.base import ParseError
from app.services.parsers.registry import parse_statement
from tests.conftest import requires_db


@pytest.fixture
def nubank_exports(tmp_path: Path) -> dict[str, Path]:
    csv = tmp_path / "Nubank_example.csv"
    csv.write_text(
        "date,title,amount\n"
        '2026-12-27,Loja Exemplo - Parcela 2/3,"1.234,50"\n'
        '2027-01-03,Estorno de Loja Exemplo,"- 20,25"\n'
        '2027-01-21,Pagamento recebido,"- 1.000,00"\n',
        encoding="utf-8",
    )
    pdf = tmp_path / "Fatura.pdf"
    report = canvas.Canvas(str(pdf))
    for lines in (
        [
            "Nubank",
            "FATURA 02 FEV 2027 EMISSÃO E ENVIO 25 JAN 2027",
            "RESUMO DA FATURA",
            "Pagamento recebido -R$ 1.000,00",
        ],
        [
            "FATURA 02 FEV 2027 EMISSÃO E ENVIO 25 JAN 2027",
            "TRANSAÇÕES DE 26 DEZ A 25 JAN",
            "Cartão de exemplo R$ 1.234,50",
            "27 DEZ **** 9123 Loja Exemplo - Parcela 2/3 R$ 1.234,50",
            "BRL 1234.50 = USD 250.00",
            "Conversão: BRL 4.94 = USD 1",
            "03 JAN Estorno de Loja Exemplo -R$ 20,25",
            "Pagamentos -R$ 1.000,00",
            "21 JAN Pagamento em 21 JAN -R$ 1.000,00",
        ],
    ):
        body = report.beginText(50, 770)
        for line in lines:
            body.textLine(line)
        report.drawText(body)
        report.showPage()
    report.save()
    return {"csv": csv, "pdf": pdf}


@pytest.fixture
def brl_config(config, monkeypatch):
    monkeypatch.setattr(config.app, "base_currency", "BRL")
    monkeypatch.setattr(config.app, "currency_symbol", "R$")
    return config


@pytest.mark.parametrize("fmt", ["csv", "pdf"])
def test_card_statement_parsed_offline(brl_config, nubank_exports, fmt):
    result = parse_statement(nubank_exports[fmt], brl_config, NullLLMClient())
    assert result.parser_name == f"nubank_{fmt}"
    assert result.metadata.institution == "Nubank"
    assert result.metadata.account_type_hint == "credit"
    purchase, refund, payment = result.transactions
    assert purchase.date == date(2026, 12, 27)
    assert purchase.raw_text == "Loja Exemplo - Parcela 2/3"
    assert purchase.amount == Decimal("-1234.50")
    assert refund.date == date(2027, 1, 3)
    assert refund.amount == Decimal("20.25")
    assert not refund.is_card_payment
    assert payment.amount == Decimal("1000.00")
    assert payment.is_card_payment
    if fmt == "pdf":
        assert purchase.card_last4 == "9123"
        assert (purchase.foreign_currency, purchase.foreign_amount) == ("USD", Decimal("250.00"))
        assert result.metadata.period_start == date(2026, 12, 26)
        assert result.metadata.period_end == date(2027, 1, 25)


@pytest.mark.parametrize("fmt", ["csv", "pdf"])
def test_card_statement_requires_reais(config, nubank_exports, fmt, monkeypatch):
    monkeypatch.setattr(config.app, "base_currency", "GBP")
    with pytest.raises(ParseError, match="moeda base do Settl precisa ser BRL"):
        parse_statement(nubank_exports[fmt], config)


@requires_db
@pytest.mark.parametrize("fmt", ["csv", "pdf"])
def test_upload_to_credit_card_without_models(
    client,
    secondary_headers,
    brl_config,
    nubank_exports,
    fmt,
):
    from app.services.providers import get_extraction_llm, get_llm

    application = client.app
    application.dependency_overrides[get_llm] = lambda: NullLLMClient()
    application.dependency_overrides[get_extraction_llm] = lambda: NullLLMClient()
    response = client.post(
        "/api/accounts",
        headers=secondary_headers,
        json={
            "institution": "Nubank",
            "account_type": "credit",
            "owner": brl_config.users.primary.id,
            "identifier_last4": "9123",
        },
    )
    assert response.status_code == 201, response.text
    account_id = response.json()["id"]
    path = nubank_exports[fmt]
    checking = next(account for account in brl_config.accounts if account.account_type == "checking")
    wrong_account = client.post(
        "/api/statements/upload",
        headers=secondary_headers,
        files={"file": (path.name, path.read_bytes())},
        data={"account_id": checking.id},
    )
    assert wrong_account.status_code == 422
    assert wrong_account.json()["detail"]["message"].startswith("Selecione um cartão de crédito")
    response = client.post(
        "/api/statements/upload",
        headers=secondary_headers,
        files={"file": (path.name, path.read_bytes())},
        data={"account_id": account_id},
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert (data["inserted"], data["parser"]) == (3, f"nubank_{fmt}")
    entries = client.get(
        "/api/transactions",
        headers=secondary_headers,
        params={"account_id": account_id, "include_transfers": True},
    ).json()["items"]
    amounts = {Decimal(entry["amount"]): entry for entry in entries}
    assert not amounts[Decimal("-1234.50")]["is_internal_transfer"]
    assert not amounts[Decimal("20.25")]["is_internal_transfer"]
    assert amounts[Decimal("1000.00")]["is_internal_transfer"]
