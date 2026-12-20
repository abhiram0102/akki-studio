def reserve(available, requested):
    if requested >= available:
        return {"accepted": False, "remaining": available}
    return {"accepted": True, "remaining": available - requested}
