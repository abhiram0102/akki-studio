from segments import split_path
from escaping import decode

def submit(url):
    return [decode(part) for part in split_path(url)]
