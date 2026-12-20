from entry import submit


def test_reported():
    assert submit([{"name":"zoe","score":1},{"name":"amy","score":1}]) == ["amy","zoe"]


def test_existing():
    assert submit([{"name":"bob","score":1},{"name":"vic","score":3}]) == ["vic","bob"]
