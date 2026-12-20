from entry import submit


def test_reported():
    assert submit("/C++/a%20b") == ["C++","a b"]


def test_existing():
    assert submit("/a%2Fb?x=1") == ["a/b"]
