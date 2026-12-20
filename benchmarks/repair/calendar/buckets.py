from datetime import timezone

def day(value):
    utc = value.replace(tzinfo=timezone.utc)
    return utc.date().isoformat()
