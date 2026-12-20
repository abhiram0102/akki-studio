from labels import normalize
from unique import distinct

def submit(rows):
    return [normalize(row) for row in distinct(rows)]
