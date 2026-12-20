def fresh(row, now):
    expires = row.get("expires")
    return expires is None or now <= expires
