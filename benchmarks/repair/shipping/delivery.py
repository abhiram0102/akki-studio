FREE_AT = 5000
STANDARD = 400

def fee(amount):
    return 0 if amount >= FREE_AT else STANDARD
