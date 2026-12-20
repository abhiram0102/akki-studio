from urllib.parse import unquote_plus

def decode(segment):
    return unquote_plus(segment, errors="strict")
