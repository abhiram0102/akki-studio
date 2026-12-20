from discounts import net
from delivery import fee

def submit(order):
    subtotal = order["subtotal"]
    discounted = net(subtotal, order["coupon"])
    return discounted + fee(subtotal)
