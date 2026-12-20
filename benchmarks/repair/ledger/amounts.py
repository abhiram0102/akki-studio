from decimal import Decimal

def total(entries):
    return sum((Decimal(str(x)) for x in entries), Decimal(0))
