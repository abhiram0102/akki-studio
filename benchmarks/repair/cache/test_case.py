from entry import submit


def test_reported():
    assert submit({"now":4,"rows":[{"expires":4,"value":"a"}]}) == []


def test_existing():
    assert submit({"now":4,"rows":[{"expires":5,"value":"b"},{"value":"c"}]}) == ["b","c"]
