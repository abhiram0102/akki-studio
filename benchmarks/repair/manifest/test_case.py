from entry import submit


def test_reported():
    assert submit([" Foo ","foo","Bar"]) == ["foo","bar"]


def test_existing():
    assert submit(["b","a","b"]) == ["b","a"]
