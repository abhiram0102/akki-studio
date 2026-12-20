from datetime import datetime

def parse(stamp):
    value = datetime.fromisoformat(stamp)
    if value.tzinfo is None:
        raise ValueError("missing timezone")
    return value
