from entry import submit


def test_reported():
    assert submit({"number": 2, "size": 2, "items": [1,2,3,4,5]}) == [3,4]


def test_existing():
    assert submit({"number": 3, "size": 2, "items": [1,2,3,4,5]}) == [5]
