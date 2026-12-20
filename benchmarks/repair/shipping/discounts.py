def net(subtotal, coupon):
    if coupon < 0:
        raise ValueError("negative coupon")
    return max(0, subtotal - coupon)
