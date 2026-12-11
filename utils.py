"""Utility helpers for SLV Roadlines Billing System."""

from __future__ import annotations

INDIAN_STATE_CODES: dict[str, str] = {
    "jammu and kashmir": "01",
    "himachal pradesh": "02",
    "punjab": "03",
    "chandigarh": "04",
    "uttarakhand": "05",
    "haryana": "06",
    "delhi": "07",
    "rajasthan": "08",
    "uttar pradesh": "09",
    "bihar": "10",
    "sikkim": "11",
    "arunachal pradesh": "12",
    "nagaland": "13",
    "manipur": "14",
    "mizoram": "15",
    "tripura": "16",
    "meghalaya": "17",
    "assam": "18",
    "west bengal": "19",
    "jharkhand": "20",
    "odisha": "21",
    "chhattisgarh": "22",
    "madhya pradesh": "23",
    "gujarat": "24",
    "dadra and nagar haveli and daman and diu": "26",
    "maharashtra": "27",
    "andhra pradesh": "37",
    "karnataka": "29",
    "goa": "30",
    "lakshadweep": "31",
    "kerala": "32",
    "tamil nadu": "33",
    "puducherry": "34",
    "andaman and nicobar islands": "35",
    "telangana": "36",
    "ladakh": "38",
}

_ONES = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
]

_TENS = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
]


def _two_digits_to_words(n: int) -> str:
    if n < 20:
        return _ONES[n]
    tens, ones = divmod(n, 10)
    return f"{_TENS[tens]} {_ONES[ones]}".strip()


def _three_digits_to_words(n: int) -> str:
    hundreds, rem = divmod(n, 100)
    parts: list[str] = []
    if hundreds:
        parts.append(f"{_ONES[hundreds]} Hundred")
    if rem:
        parts.append(_two_digits_to_words(rem))
    return " ".join(parts)


def number_to_indian_words(amount: float | int) -> str:
    """Convert a numeric amount into Indian Rupee words (Lakhs / Crores)."""
    if amount is None:
        return "Zero Rupees Only"

    rounded = round(float(amount), 2)
    if rounded == 0:
        return "Zero Rupees Only"

    negative = rounded < 0
    rounded = abs(rounded)
    rupees = int(rounded)
    paise = int(round((rounded - rupees) * 100))

    parts: list[str] = []
    crores, rem = divmod(rupees, 10_000_000)
    lakhs, rem = divmod(rem, 100_000)
    thousands, rem = divmod(rem, 1_000)

    if crores:
        parts.append(f"{number_to_indian_words_raw(crores)} Crore")
    if lakhs:
        parts.append(f"{_two_digits_to_words(lakhs)} Lakh")
    if thousands:
        parts.append(f"{_two_digits_to_words(thousands)} Thousand")
    if rem:
        parts.append(_three_digits_to_words(rem))

    rupee_text = " ".join(parts).strip() or "Zero"
    result = f"{rupee_text} Rupees"
    if paise:
        result += f" and {_two_digits_to_words(paise)} Paise"
    if negative:
        result = f"Minus {result}"
    return f"{result} Only"


def number_to_indian_words_raw(n: int) -> str:
    """Helper for numbers >= 100 in crore position."""
    if n < 100:
        return _two_digits_to_words(n)
    if n < 1000:
        return _three_digits_to_words(n)
    thousands, rem = divmod(n, 1000)
    res = f"{_two_digits_to_words(thousands)} Thousand"
    if rem:
        res += f" {_three_digits_to_words(rem)}"
    return res.strip()


def format_indian_currency(value: float | int | str | None) -> str:
    """Format number in Indian grouping (e.g. 47,000 or 13,95,635)."""
    if value is None or value == "":
        return ""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return str(value)

    negative = num < 0
    num = abs(num)
    if num.is_integer():
        int_str = str(int(num))
        dec_str = ""
    else:
        formatted = f"{num:.2f}"
        int_str, dec_str = formatted.split(".")
        dec_str = f".{dec_str}"

    if len(int_str) <= 3:
        grouped = int_str
    else:
        last_three = int_str[-3:]
        rest = int_str[:-3]
        chunks: list[str] = []
        while len(rest) > 2:
            chunks.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            chunks.append(rest)
        grouped = ",".join(reversed(chunks)) + "," + last_three

    return f"-{grouped}{dec_str}" if negative else f"{grouped}{dec_str}"
