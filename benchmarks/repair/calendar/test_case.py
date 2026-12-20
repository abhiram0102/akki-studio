from entry import submit


def test_reported():
    assert submit("2024-01-01T00:30:00+02:00") == "2023-12-31"


def test_existing():
    assert submit("2024-01-01T12:30:00Z") == "2024-01-01"
