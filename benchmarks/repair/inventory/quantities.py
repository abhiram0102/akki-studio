def amounts(row):
    values = int(row["available"]), int(row["requested"])
    if min(values) < 0:
        raise ValueError("negative inventory")
    return values
