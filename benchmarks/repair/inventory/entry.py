from quantities import amounts
from stock import reserve

def submit(row):
    available, requested = amounts(row)
    return reserve(available, requested)
