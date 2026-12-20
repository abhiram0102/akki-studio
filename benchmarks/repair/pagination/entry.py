from bounds import window
from listing import page

def submit(query):
    start, stop = window(query["number"], query["size"])
    return page(query["items"], start, stop)
