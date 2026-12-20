from entry import submit


def test_reported():
    assert submit(["1.005"]) == 101


def test_existing():
    assert submit(["0.004","0.004"]) == 1
