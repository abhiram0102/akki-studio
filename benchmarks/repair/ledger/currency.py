from decimal import Decimal, ROUND_HALF_EVEN

def cents(value):
    return int((value * 100).quantize(Decimal("1"), rounding=ROUND_HALF_EVEN))
