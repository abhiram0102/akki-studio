from amounts import total
from currency import cents

def submit(entries):
    return cents(total(entries))
