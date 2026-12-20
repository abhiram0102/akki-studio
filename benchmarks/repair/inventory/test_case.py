from entry import submit


def test_reported():
    assert submit({"available": 1, "requested": 1}) == {"accepted": True, "remaining": 0}


def test_existing():
    assert submit({"available": 1, "requested": 2}) == {"accepted": False, "remaining": 1}
