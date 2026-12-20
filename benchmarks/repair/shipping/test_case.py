from entry import submit


def test_reported():
    assert submit({"subtotal":5200,"coupon":400}) == 5200


def test_existing():
    assert submit({"subtotal":5000,"coupon":0}) == 5000
