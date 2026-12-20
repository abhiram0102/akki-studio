from urllib.parse import urlsplit

def split_path(url):
    return [part for part in urlsplit(url).path.split("/") if part]
