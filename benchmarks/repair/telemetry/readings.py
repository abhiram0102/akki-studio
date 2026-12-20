def samples(rows):
    return [r["value"] for r in rows if r.get("value")]
