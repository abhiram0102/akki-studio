def ranked(players):
    return sorted(players, key=lambda p: (p["score"], p["name"]), reverse=True)
