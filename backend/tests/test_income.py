from datetime import date
from decimal import Decimal

from app.models import IncomeReceipt, IncomeSource, LedgerPeriod, SettlementSnapshot
from app.services import balance, settlement
from tests.conftest import requires_db
from tests.factories import make_transaction

NOV = "2025-11"
DEC = "2025-12"
PRIMARY = "user_primary"
SECONDARY = "user_secondary"
D = Decimal


def send(client, method, path, headers, body=None, *, expected=200):
    response = client.request(method, f"/api{path}", headers=headers, json=body)
    assert response.status_code == expected, response.text
    return response.json() if response.content else None


def source(client, headers, key, user, expected=None, name="Work"):
    return send(client, "POST", f"/income/{key}/sources", headers, {
        "user_id": user, "name": name, "expected": expected,
    }, expected=201)


def receipt(client, headers, key, source_id, amount, day=3):
    return send(client, "POST", f"/income/{key}/sources/{source_id}/receipts", headers, {
        "received_on": f"{key}-{day:02d}", "amount": amount,
    }, expected=201)


def expense(db, config, key, amount, **kwargs):
    return make_transaction(
        db, config, transaction_date=date.fromisoformat(f"{key}-03"), amount=amount, **kwargs,
    )


@requires_db
def test_monthly_income_settlement_and_close(client, primary_headers, secondary_headers, seeded_db, config):
    p = primary_headers
    s = secondary_headers
    primary = source(client, p, NOV, PRIMARY, "9000")
    secondary = source(client, s, NOV, SECONDARY, "4000")
    receipt(client, s, NOV, primary["id"], "3000")
    receipt(client, p, NOV, primary["id"], "5000", day=12)
    receipt(client, p, NOV, secondary["id"], "4000")
    expense(seeded_db, config, NOV, "-3000")
    expense(seeded_db, config, NOV, "-1000", claim_type="primary_personal")
    expense(seeded_db, config, NOV, "-800", claim_type="secondary_personal")
    expense(seeded_db, config, NOV, "8000", category="Income:Salary")
    expense(seeded_db, config, NOV, "1000", category="Transfers:Settlement")
    seeded_db.commit()

    report = send(client, "GET", f"/income/{NOV}", s)
    assert D(report["actual"]) == 12000
    assert D(report["outstanding"]) == 1000
    assert D(report["attributed_expenses"]) == 4800
    assert D(report["result"]) == 7200
    assert [D(row["result"]) for row in report["people"]] == [5000, 2200]
    assert [D(row["shared_expenses"]) for row in report["people"]] == [2000, 1000]
    assert report["allocation"]["status"] == "provisional"
    remit = send(client, "GET", f"/settlement/{NOV}", p)
    assert D(remit["secondary_share_of_primary_paid_shared"]) == 1000
    assert D(remit["settlement_payments_received"]) == 1000

    send(client, "POST", f"/periods/{NOV}/close", p, expected=409)
    assert send(client, "POST", f"/income/{NOV}/confirm", s)["status"] == "confirmed"
    send(client, "POST", f"/periods/{NOV}/close", s)
    closed = send(client, "GET", f"/income/{NOV}", p)
    assert closed["is_closed"] and closed["recorded_at"]
    send(client, "DELETE", f"/income/{NOV}/sources/{primary['id']}", s, expected=409)

    december_primary = source(client, p, DEC, PRIMARY, "8000")
    december_secondary = source(client, s, DEC, SECONDARY, name="Projects")
    receipt(client, s, DEC, december_primary["id"], "8000")
    rcpt = receipt(client, p, DEC, december_secondary["id"], "8000")
    expense(seeded_db, config, DEC, "-3000")
    seeded_db.commit()
    december = send(client, "GET", f"/income/{DEC}", s)
    assert D(december["allocation"]["primary_ratio"]) == D("0.5")
    assert december["expected"] is None
    send(client, "PUT", f"/income/{DEC}/sources/{december_secondary['id']}/receipts/{rcpt['id']}", p, {
        "received_on": f"{DEC}-03", "amount": "4000",
    })
    assert send(client, "GET", f"/income/{NOV}", s) == closed
    history = send(client, "GET", f"/income/history?start={NOV}&end={DEC}", p)
    assert [row["period_key"] for row in history] == [DEC, NOV]
    assert all(row["sources"] == [] for row in history)

    send(client, "POST", f"/periods/{NOV}/reopen", s)
    assert send(client, "GET", f"/income/{NOV}", p)["recorded_at"] == closed["recorded_at"]
    assert seeded_db.get(SettlementSnapshot, NOV) is not None
    receipt(client, s, NOV, primary["id"], "1000", day=28)
    send(client, "POST", f"/periods/{NOV}/close", p, expected=409)
    send(client, "POST", f"/income/{NOV}/confirm", p)
    send(client, "POST", f"/periods/{NOV}/close", p)
    assert D(send(client, "GET", f"/income/{NOV}", s)["actual"]) == 13000


@requires_db
def test_missing_zero_and_equal_allocation(client, secondary_headers, seeded_db, config):
    h = secondary_headers
    a = source(client, h, NOV, PRIMARY, "0")
    b = source(client, h, NOV, SECONDARY, "120.25")
    expense(seeded_db, config, NOV, "-100.01")
    seeded_db.commit()
    assert send(client, "GET", f"/income/{NOV}", h)["allocation"]["status"] == "missing"
    partial = send(client, "GET", f"/settlement/{NOV}", h)
    assert partial["net_owed_by_secondary"] is None and partial["balance"] is None
    receipt(client, h, NOV, a["id"], "0")
    zero = receipt(client, h, NOV, b["id"], "0")
    assert send(client, "GET", f"/income/{NOV}", h)["allocation"]["status"] == "both_zero"
    path = f"/income/{NOV}/sources/{b['id']}/receipts/{zero['id']}"
    send(client, "PUT", path, h, {"received_on": f"{NOV}-03", "amount": "120.25"})
    assert send(client, "GET", f"/income/{NOV}", h)["allocation"]["status"] == "confirm_zero"
    assert D(send(client, "POST", f"/income/{NOV}/confirm", h)["secondary_ratio"]) == 1
    report = send(client, "GET", f"/income/{NOV}", h)
    assert report["people"][0]["savings_rate"] is None
    assert [D(row["shared_expenses"]) for row in report["people"]] == [0, D("100.01")]
    send(client, "DELETE", path, h, expected=204)
    assert send(client, "GET", f"/income/{NOV}", h)["allocation"]["status"] == "missing"

    send(client, "PUT", "/settings/household", h, {"split_strategy": "equal_50_50"})
    report = send(client, "GET", f"/income/{NOV}", h)
    assert [D(row["shared_expenses"]) for row in report["people"]] == [D("50.01"), D("50")]
    send(client, "POST", f"/periods/{NOV}/close", h)


@requires_db
def test_income_crud_is_independent_of_statement_data(client, primary_headers, secondary_headers, seeded_db, config):
    h = primary_headers
    assert client.get(f"/api/income/{NOV}").status_code == 401
    send(client, "GET", "/income/0000-02", h, expected=422)
    send(client, "POST", f"/income/{NOV}/sources", h, {
        "user_id": PRIMARY, "name": "Invalid precision", "expected": "0.001",
    }, expected=422)
    entry = source(client, h, NOV, PRIMARY, "4000")
    receipt(client, secondary_headers, NOV, entry["id"], "1500")
    other = source(client, h, NOV, PRIMARY, "500", "Other")
    receipt(client, h, NOV, other["id"], "1000")
    credit = expense(seeded_db, config, NOV, "1500", category="Income:Salary")
    seeded_db.commit()
    send(client, "DELETE", f"/transactions/{credit.id}", h, expected=204)
    result = send(client, "GET", f"/income/{NOV}", h)
    assert D(result["people"][0]["actual"]) == 2500
    assert D(result["people"][0]["outstanding"]) == 2500  # overpayment on Other offsets nothing

    assert NOV in {row["period_key"] for row in send(client, "GET", "/periods", h)}
    send(client, "POST", f"/income/{NOV}/sources/{entry['id']}/receipts", h, {
        "received_on": f"{DEC}-03", "amount": "1000",
    }, expected=422)
    send(client, "PUT", f"/income/{NOV}/sources/{entry['id']}", secondary_headers, {
        "user_id": SECONDARY, "name": "New name", "expected": "1800",
    })
    send(client, "POST", "/system/reset", h, {"scope": "transactions", "confirm": "DELETE TRANSACTIONS"})
    assert D(send(client, "GET", f"/income/{NOV}", h)["people"][1]["actual"]) == 1500
    send(client, "DELETE", f"/income/{NOV}/sources/{entry['id']}", h, expected=204)
    assert seeded_db.query(IncomeReceipt).count() == 1
    send(client, "POST", "/system/reset", h, {"scope": "everything", "confirm": "DELETE EVERYTHING"})
    assert seeded_db.query(IncomeSource).count() == 0
    assert seeded_db.get(LedgerPeriod, NOV) is None


@requires_db
def test_unallocated_debt_stops_at_a_checkpoint(client, secondary_headers, seeded_db, config):
    h = secondary_headers
    expense(seeded_db, config, NOV, "-100")
    seeded_db.commit()
    assert balance.compute_balance(seeded_db, DEC, config) is None
    entry = send(client, "POST", "/settlement/entries", h, {
        "kind": "checkpoint", "entry_date": f"{DEC}-03", "amount": "20",
    }, expected=201)
    assert entry["created_by"] == SECONDARY
    assert balance.compute_balance(seeded_db, DEC, config).balance_out == D("20")
    assert settlement.compute_settlement(seeded_db, NOV, config).net_owed_by_secondary is None


@requires_db
def test_confirm_expected_income_records_adjusted_amount_once(client, primary_headers, secondary_headers):
    entry = source(client, primary_headers, NOV, PRIMARY, "2500")
    pathname = f"/income/{NOV}/sources/{entry['id']}/confirm"
    body = {"received_on": f"{NOV}-13", "amount": "2350.75"}

    send(client, "POST", pathname, secondary_headers, {**body, "received_on": f"{DEC}-13"}, expected=422)
    first = send(client, "POST", pathname, secondary_headers, body, expected=201)
    assert D(first["amount"]) == D("2350.75")
    send(client, "POST", pathname, primary_headers, body, expected=409)
    row = send(client, "GET", f"/income/{NOV}", primary_headers)["sources"][0]
    assert D(row["expected"]) == D("2500")
    assert D(row["actual"]) == D("2350.75")
    assert D(row["outstanding"]) == D("149.25")
    assert [r["id"] for r in row["receipts"]] == [first["id"]]
