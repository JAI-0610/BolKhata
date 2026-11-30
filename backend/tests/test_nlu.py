from __future__ import annotations

from backend.nlu import parse_command


def test_dynamic_add_stock_creates_brand_new_products():
    # Empty shop (0 inventory)
    res = parse_command("Stock mein 25 kilo basmati rice add karo", [], [])
    assert res["status"] == "OK"
    assert res["intent"] == "ADD_STOCK"
    assert res["items"][0]["name"] == "Basmati Rice"
    assert res["items"][0]["quantity"] == 25.0
    assert res["items"][0]["unit"] == "kg"
    assert res["items"][0]["isNew"] is True

    res2 = parse_command("10 packet Maggi stock add karo", [], [])
    assert res2["status"] == "OK"
    assert res2["intent"] == "ADD_STOCK"
    assert res2["items"][0]["name"] == "Maggi"
    assert res2["items"][0]["quantity"] == 10.0
    assert res2["items"][0]["unit"] == "packet"


def test_dynamic_check_stock_against_live_shop_inventory():
    live_inv = [
        {
            "id": "inv-basmati",
            "name": "Basmati Rice",
            "unit": "kg",
            "stock": 25.0,
            "lowStockThreshold": 5.0,
            "aliases": ["basmati rice"],
        }
    ]
    res = parse_command("Basmati rice kitna kilo bacha hai?", [], live_inv)
    assert res["status"] == "OK"
    assert res["intent"] == "CHECK_STOCK"
    assert res["items"][0]["inventoryId"] == "inv-basmati"

    # Fuzzy ASR typo recovery against dynamic shop inventory
    fuzzy = parse_command("basmatee rice kitna kilo bacha hai?", [], live_inv)
    assert fuzzy["status"] == "OK"
    assert fuzzy["intent"] == "CHECK_STOCK"
    assert fuzzy["items"][0]["inventoryId"] == "inv-basmati"


def test_dynamic_add_credit_auto_creates_new_customer():
    res = parse_command("Vikram ke khate mein 350 rupaye likh do", [], [])
    assert res["status"] == "OK"
    assert res["intent"] == "ADD_CREDIT"
    assert res["newCustomerName"] == "Vikram"
    assert res["autoCreateCustomer"] is True
    assert res["amount"] == 350.0


def test_disambiguation_when_shop_has_two_customers_with_same_first_name():
    customers = [
        {"id": "c1", "name": "Kiran (Main Road)", "tag": "Main Road", "balance": 100.0},
        {"id": "c2", "name": "Kiran (Tailor)", "tag": "Tailor", "balance": 50.0},
    ]
    step1 = parse_command("Kiran ke khate mein 200 rupaye likh do", customers, [])
    assert step1["status"] == "DISAMBIGUATE_CUSTOMER"
    assert len(step1["candidates"]) == 2

    step2 = parse_command("Tailor", customers, [], pending_action=step1["pendingAction"])
    assert step2["status"] == "OK"
    assert step2["customer"]["id"] == "c2"
    assert step2["amount"] == 200.0


def test_cash_sale_and_payment_and_edit_undo_closing():
    customers = [{"id": "c1", "name": "Vikram", "tag": "", "balance": 350.0}]
    inventory = [
        {
            "id": "inv-basmati",
            "name": "Basmati Rice",
            "unit": "kg",
            "stock": 25.0,
            "lowStockThreshold": 5.0,
            "aliases": ["basmati rice"],
        }
    ]

    sale = parse_command("2 kilo basmati rice cash 180 rupaye", customers, inventory)
    assert sale["status"] == "OK"
    assert sale["intent"] == "CASH_SALE"
    assert sale["mode"] == "CASH"
    assert sale["items"][0]["inventoryId"] == "inv-basmati"
    assert sale["items"][0]["quantity"] == 2.0
    assert sale["amount"] == 180.0

    pay = parse_command("Vikram ne 200 UPI bheja", customers, inventory)
    assert pay["status"] == "OK"
    assert pay["intent"] == "RECORD_PAYMENT"
    assert pay["mode"] == "UPI"
    assert pay["amount"] == 200.0

    edit = parse_command("Amount 180 nahi 190 hai", customers, inventory)
    assert edit["status"] == "OK"
    assert edit["intent"] == "EDIT_AMOUNT"
    assert edit["amount"] == 190.0

    undo = parse_command("Last entry cancel karo", customers, inventory)
    assert undo["status"] == "OK"
    assert undo["intent"] == "UNDO"

    closing = parse_command("Aaj ka hisaab batao", customers, inventory)
    assert closing["status"] == "OK"
    assert closing["intent"] == "CLOSING_SUMMARY"


def test_noise_rejection():
    for bad in ["", "uh hmm", "testing mic", "random gibberish xyz"]:
        res = parse_command(bad, [], [])
        assert res["status"] == "NOISE"
        assert "Shoor zyada hai" in res["spokenPrompt"]
