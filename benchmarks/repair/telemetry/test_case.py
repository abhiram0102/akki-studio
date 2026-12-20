from entry import submit


def test_reported():
    assert submit([{"value":0},{"value":10}]) == 5


def test_existing():
    assert submit([{"value":None},{}]) == None
