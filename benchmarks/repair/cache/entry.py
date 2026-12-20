from lifetime import fresh
from payload import values

def submit(batch):
    return values(r for r in batch["rows"] if fresh(r, batch["now"]))
