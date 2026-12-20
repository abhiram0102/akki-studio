from timestamps import parse
from buckets import day

def submit(stamp):
    return day(parse(stamp))
