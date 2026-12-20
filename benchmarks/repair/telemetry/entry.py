from readings import samples
from aggregate import mean

def submit(rows):
    return mean(samples(rows))
